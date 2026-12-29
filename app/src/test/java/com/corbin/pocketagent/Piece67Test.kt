package com.corbin.pocketagent

import kotlinx.coroutines.runBlocking
import org.json.JSONObject
import org.junit.After
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNotNull
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test
import java.io.File

class Piece67Test {
    @After
    fun clearBridge() {
        ApprovalBridge.gate = null
        ApprovalBridge.registry = null
        ApprovalBridge.autoApprove = false
    }

    @Test
    fun pinNeedsSixDigitsStoresOnlySaltedHashAndLocksOneMinuteAfterFiveWrongTries() {
        assertFalse(VaultPinRules.validPin("12345"))
        assertFalse(VaultPinRules.validPin("12ab56"))
        assertTrue(VaultPinRules.validPin("135790"))
        val a = VaultPinRules.setPin("135790")
        val b = VaultPinRules.setPin("135790")
        assertTrue(a.ok)
        assertTrue(a.state!!.hash.isNotEmpty())
        assertTrue(a.state!!.salt.isNotEmpty())
        assertTrue(a.state!!.hash != b.state!!.hash)
        assertFalse(a.state!!.hash.contains("135790"))
        assertFalse(a.state!!.salt.contains("135790"))
        assertEquals(VaultRules.PIN_MIN_LINE, VaultPinRules.setPin("123").error)
        val st = a.state!!
        val ok = VaultPinRules.verify("135790", st, 1000L)
        assertTrue(ok.ok)
        assertEquals(0, ok.state!!.failed)
        var cur = st
        for (i in 1..4) {
            val r = VaultPinRules.verify("000000", cur, 1000L)
            assertFalse(r.ok)
            assertEquals(VaultRules.PIN_WRONG, r.error)
            cur = r.state!!
        }
        val fifth = VaultPinRules.verify("000000", cur, 1000L)
        assertFalse(fifth.ok)
        assertTrue(fifth.locked)
        assertEquals(VaultRules.PIN_LOCKED, fifth.error)
        assertEquals(61000L, fifth.lockUntil)
        val locked = VaultPinRules.verify("135790", fifth.state!!, 60999L)
        assertFalse(locked.ok)
        assertTrue(locked.locked)
        val after = VaultPinRules.verify("135790", fifth.state!!, 61000L)
        assertTrue(after.ok)
    }

    @Test
    fun vaultPortableEncryptsWithPinAndDetectsPlainJson() {
        val secret = "ExportSecret!42"
        val payload = JSONObject().put("version", 1).put("entries", org.json.JSONArray().put(JSONObject().put("secret", secret).put("site", "Namecheap"))).toString()
        val enc = VaultPortable.encrypt(payload, "135790")
        assertFalse(enc.contains(secret))
        assertFalse(enc.contains("Namecheap"))
        assertTrue(VaultPortable.isEncryptedExport(enc))
        assertFalse(VaultPortable.looksPlainVault(enc))
        assertEquals(secret, JSONObject(VaultPortable.decrypt(enc, "135790")!!).getJSONArray("entries").getJSONObject(0).getString("secret"))
        assertNull(VaultPortable.decrypt(enc, "000000"))
        assertEquals(VaultRules.PLAIN_EXPORT_REFUSED, VaultRules.PLAIN_EXPORT_REFUSED)
        assertTrue(VaultRules.PLAIN_EXPORT_REFUSED.contains("Plain JSON export is refused"))
        assertTrue(VaultRules.PLAIN_IMPORT_REFUSED.contains("Plain JSON vault files are refused"))
        val plain = JSONObject().put("rows", org.json.JSONArray().put(JSONObject().put("site", "x").put("secret", "leak"))).toString()
        assertTrue(VaultPortable.looksPlainVault(plain))
        assertFalse(VaultPortable.isEncryptedExport(plain))
    }

    @Test
    fun onePasswordHandoffDoesNothingWithoutCredentialAndReadsOneItemThroughItsApi() {
        val none = OnePasswordRules.read("", "op://Personal/Mail/password") { _, _ -> Pair(200, "{}") }
        assertFalse(none.ok)
        assertEquals(VaultRules.ONEPASSWORD_NOT_AVAILABLE, none.error)
        assertTrue(VaultRules.ONEPASSWORD_NO_CRED.contains("No 1Password credential is set"))
        val badRef = OnePasswordRules.read("ops_token_123456", "not-a-reference")
        assertFalse(badRef.ok)
        assertEquals(VaultRules.ONEPASSWORD_BAD_REF, badRef.error)
        val ref = OnePasswordRules.read("op://Personal/Mail/password", "") { _, _ -> Pair(200, "{}") }
        assertFalse(ref.ok)
        assertEquals(VaultRules.ONEPASSWORD_TOKEN_REQUIRED, ref.error)
        var seenUrl = ""
        var seenAuth = ""
        val item = """{"fields":[{"id":"username","value":"corbin@example.com"},{"id":"password","value":"ItemSecret!99"}]}"""
        val ok = OnePasswordRules.read("ops_service_account_token_123456", "op://Personal/Mail/password") { url, headers ->
            seenUrl = url
            seenAuth = headers["Authorization"].orEmpty()
            Pair(200, item)
        }
        assertTrue(ok.ok)
        assertEquals("ItemSecret!99", ok.value)
        assertEquals("https://api.1password.com/v1/vaults/Personal/items/Mail", seenUrl)
        assertEquals("Bearer ops_service_account_token_123456", seenAuth)
        assertNotNull(OnePasswordRules.parseReference("op://Vault/Item/field"))
        assertNull(OnePasswordRules.parseReference("plain"))
        val fail = OnePasswordRules.read("ops_token", "op://Personal/Mail/password") { _, _ -> Pair(401, "{}") }
        assertFalse(fail.ok)
        assertEquals(VaultRules.ONEPASSWORD_API_FAILED, fail.error)
    }

    @Test
    fun vaultWordsFillScriptAndValidationMatchDesktopAndNeverShowSecret() {
        assertEquals("signing in to Namecheap as corbin@example.com", VaultRules.lockedLine("Namecheap", "corbin@example.com"))
        assertEquals("signing in to Namecheap", VaultRules.lockedLine("Namecheap", ""))
        assertEquals("Signed in to Namecheap as corbin@example.com.", VaultRules.signedInLine("Namecheap", "corbin@example.com"))
        assertTrue(VaultRules.noEntryLine("Namecheap").contains("don't have a saved login for Namecheap"))
        assertTrue(VaultRules.noEntryLine("Namecheap").contains("sign in yourself on the browser card"))
        assertTrue(VaultRules.copyConfirmBody("Namecheap login").contains("Copy the secret for Namecheap login"))
        assertTrue(VaultRules.copyConfirmBody("Namecheap login").contains("clears in 30 seconds"))
        assertEquals("Vault use: saved login on a page", VaultRules.APPROVAL_LABEL)
        assertEquals(VaultRules.SITE_REQUIRED, VaultRules.entryError("", "", "login", "pw", false))
        assertEquals(VaultRules.NAME_REQUIRED, VaultRules.entryError("", "Site", "login", "pw", false))
        assertEquals(VaultRules.PASSWORD_REQUIRED, VaultRules.entryError("N", "Site", "login", "", false))
        assertEquals(VaultRules.TOKEN_REQUIRED, VaultRules.entryError("N", "Site", "key", "", false))
        assertNull(VaultRules.entryError("N", "Site", "key", "", true))
        val entry = VaultToolEntry(1, "Namecheap", "https://www.namecheap.com/login", "corbin@example.com", "", "login", "Namecheap login")
        val detail = VaultRules.approvalDetail(entry)
        assertTrue(detail.contains("Site: Namecheap"))
        assertTrue(detail.contains("Username: corbin@example.com"))
        assertTrue(detail.contains("Secret: saved password or token (never shown)"))
        assertTrue(detail.contains("fills the login form and presses sign in"))
        val script = VaultRules.fillAndSignInScript("corbin@example.com", "RunSecret!77")
        assertTrue(script.contains("RunSecret!77"))
        assertTrue(script.contains("corbin@example.com"))
        assertTrue(script.contains("b.click()"))
        assertTrue(script.contains("signed-in"))
        assertFalse(script.contains("console."))
        assertFalse(script.contains("fetch("))
        assertTrue(VaultRules.MASKED_LINE.contains("hidden"))
        assertFalse(VaultRules.MASKED_LINE.contains("RunSecret"))
    }

    private class BotBackend(private val bot: Bot, val db: InMemoryBackend = InMemoryBackend()) : MemoryBackend by db {
        override fun permissionBot(id: Long): Bot? = if (id == bot.id) bot else null
    }

    private class ScriptedStore : ApprovalStore {
        val rows = mutableListOf<ApprovalRecord>()
        var next = 1L
        override fun addApproval(what: String, target: String, payload: String, made: Long): Long = addApprovalFull(what, target, payload, made, 1, "Rook", "Chat", "low")
        override fun addApprovalFull(what: String, target: String, payload: String, made: Long, botId: Long, botName: String, chat: String, risk: String): Long {
            val id = next++
            rows.add(ApprovalRecord(id, what, target, payload, "waiting", made, 0, botId, botName, chat, risk))
            return id
        }
        override fun setApprovalStatus(id: Long, status: String, decided: Long) {
            val i = rows.indexOfFirst { it.id == id }
            if (i >= 0) rows[i] = rows[i].copy(status = status, decided = decided)
        }
        override fun waitingApprovals(): List<ApprovalRecord> = rows.filter { it.status == "waiting" }
        override fun approvals(): List<ApprovalRecord> = rows.toList()
    }

    private class FakeVaultOps(
        val entries: List<VaultToolEntry>,
        val useEntry: VaultToolEntry? = entries.firstOrNull(),
        val secret: String = "RunSecret!77",
        val locked: Boolean = false
    ) : VaultToolOps {
        var searchCalls = 0
        var useCalls = 0
        var secretCalls = 0
        var marked = mutableListOf<Long>()
        override suspend fun search(query: String): VaultToolLookup {
            searchCalls++
            if (locked) return VaultToolLookup(message = "Vault is locked. Unlock it first.", ok = false)
            val logins = entries.map { VaultLogin(it.id, it.site, it.url, it.username, it.note) }
            return VaultToolLookup(VaultRules.search(logins, query).map { VaultToolEntry(it.id, it.site, it.url, it.username, it.note, it.kind, it.name, it.botId) })
        }
        override suspend fun find(query: String, pageUrl: String, botId: Long): VaultToolUse {
            useCalls++
            if (locked) return VaultToolUse(false, message = "Vault is locked. Unlock it first.")
            return VaultToolUse(true, useEntry)
        }
        override suspend fun secret(id: Long): String? { secretCalls++; return if (useEntry != null) secret else null }
        override suspend fun markUsed(id: Long, at: Long) { marked.add(id) }
    }

    private class FakeWeb(private val page: WebPageInfo, private val fillOk: Boolean = true) : WebOps {
        var signInWaits = 0
        var fillCalls = 0
        var filledUser = ""
        var filledSecret = ""
        override suspend fun open(url: String) = PageInfo(url, page.title, page.text, null)
        override suspend fun readPage() = page.text
        override suspend fun click(target: String) = "Clicked"
        override suspend fun typeInto(field: String, text: String) = "Typed"
        override suspend fun scroll(direction: String) = "Scrolled"
        override suspend fun waitFor(ms: Long?, text: String?) = "Waited"
        override suspend fun goBack() = "Back"
        override suspend fun describe() = page.title
        override suspend fun uploadFile(field: String, file: File) = "Uploaded"
        override suspend fun snapshot(): WebPageInfo? = page
        override suspend fun askUserSignIn(): Boolean { signInWaits++; return true }
        override suspend fun vaultFillAndSignIn(username: String, secret: String): Boolean {
            fillCalls++; filledUser = username; filledSecret = secret; return fillOk
        }
    }

    private fun runner(memory: MemoryService, vault: VaultToolOps, web: WebOps): ToolRunner {
        val dir = java.nio.file.Files.createTempDirectory("p67").toFile()
        return ToolRunner(memory = memory, files = FileStore(dir, dir), vaultOps = vault, web = web)
    }

    @Test
    fun vaultUseAsksApprovalFirstFillsAndSignsInAndLeaksNoSecret() = runBlocking {
        val bot = Bot(1, "Rook", "", "blue")
        val backend = BotBackend(bot)
        val memory = MemoryService(backend, botId = 1)
        val entry = VaultToolEntry(1, "Namecheap", "https://www.namecheap.com/login", "corbin@example.com", "", "login", "Namecheap login", 1)
        val vault = FakeVaultOps(listOf(entry), entry, "RunSecret!77")
        val page = WebPageInfo("https://www.namecheap.com/login", "Namecheap sign in", "Sign in", hasPassword = true)
        val web = FakeWeb(page)
        val store = ScriptedStore()
        var captured: ApprovalRequest? = null
        ApprovalBridge.gate = ApprovalGate(store, { false }, { 5000L }, show = { req, _ -> captured = req; true })
        val r = runner(memory, vault, web).run(ToolCall("vault_use", JSONObject().put("query", "Namecheap")))
        assertTrue(r.ok)
        assertEquals(1, vault.useCalls)
        assertEquals(1, vault.secretCalls)
        assertEquals(1, web.fillCalls)
        assertEquals("corbin@example.com", web.filledUser)
        assertEquals("RunSecret!77", web.filledSecret)
        assertNotNull(captured)
        assertEquals("vault_use", captured!!.tool)
        assertEquals(VaultRules.APPROVAL_LABEL, captured!!.action)
        assertEquals("Vault use: saved login on a page", captured!!.action)
        assertTrue(captured!!.target.contains("Use saved login for Namecheap as corbin@example.com"))
        assertTrue(captured!!.detail.contains("Site: Namecheap"))
        assertFalse(captured!!.detail.contains("RunSecret!77"))
        assertEquals("Signed in to Namecheap as corbin@example.com.", r.text)
        assertFalse(r.text.contains("RunSecret!77"))
        val log = runnerLogText(store, captured!!)
        assertFalse(log.contains("RunSecret!77"))
        assertEquals(listOf(1L), vault.marked)
    }

    private fun runnerLogText(store: ScriptedStore, req: ApprovalRequest): String =
        store.rows.joinToString("\n") { it.what + " " + it.target + " " + it.payload + " " + it.risk } + "\n" + req.payloadJson()

    @Test
    fun vaultUseDenyUsesNoSecretMissingEntryOffersHandoffAndPermissionGateBlocksBeforeApproval() = runBlocking {
        val bot = Bot(1, "Rook", "", "blue")
        val memory = MemoryService(BotBackend(bot), botId = 1)
        val entry = VaultToolEntry(1, "Namecheap", "https://www.namecheap.com/login", "corbin@example.com", "", "login", "Namecheap login", 1)
        val page = WebPageInfo("https://www.namecheap.com/login", "Namecheap sign in", "Sign in", hasPassword = true)
        val store = ScriptedStore()
        var shows = 0
        ApprovalBridge.gate = ApprovalGate(store, { false }, { 5000L }, show = { _, _ -> shows++; false })
        val deniedVault = FakeVaultOps(listOf(entry), entry)
        val deniedWeb = FakeWeb(page)
        val denied = runner(memory, deniedVault, deniedWeb).run(ToolCall("vault_use", JSONObject().put("query", "Namecheap")))
        assertFalse(denied.ok)
        assertTrue(denied.text.contains("You said no"))
        assertEquals(0, deniedWeb.fillCalls)
        assertEquals(0, deniedVault.secretCalls)
        assertEquals(1, shows)

        shows = 0
        val missingVault = FakeVaultOps(emptyList(), null)
        val missingWeb = FakeWeb(page)
        val missing = runner(memory, missingVault, missingWeb).run(ToolCall("vault_use", JSONObject().put("query", "Unknown Site")))
        assertFalse(missing.ok)
        assertTrue(missing.text.contains("don't have a saved login for Unknown Site"))
        assertTrue(missing.text.contains("sign in yourself on the browser card"))
        assertEquals(1, missingWeb.signInWaits)
        assertEquals(0, shows)

        val restrictedBot = Bot(2, "Scout", "", "green", denyVault = "1")
        val restrictedMemory = MemoryService(BotBackend(restrictedBot), botId = 2)
        val blockedVault = FakeVaultOps(listOf(entry), entry)
        val blockedWeb = FakeWeb(page)
        val blocked = runner(restrictedMemory, blockedVault, blockedWeb).run(ToolCall("vault_use", JSONObject().put("query", "Namecheap")))
        assertFalse(blocked.ok)
        assertTrue(blocked.text.contains("Vault item \"Namecheap\" is off for this bot."))
        assertEquals(1, blockedVault.useCalls)
        assertEquals(0, blockedVault.secretCalls)
        assertEquals(0, blockedWeb.fillCalls)
    }

    @Test
    fun vaultUseBlockedInAbliteratedAndByToolPermission() = runBlocking {
        val bot = Bot(1, "Rook", "", "blue", denyTools = "vault_use")
        val memory = MemoryService(BotBackend(bot), botId = 1)
        val entry = VaultToolEntry(1, "Namecheap", "https://www.namecheap.com/login", "corbin@example.com", "", "login", "Namecheap login", 1)
        val vault = FakeVaultOps(listOf(entry), entry)
        val web = FakeWeb(WebPageInfo("https://www.namecheap.com/login", "Sign in", "", hasPassword = true))
        val blocked = runner(memory, vault, web).run(ToolCall("vault_use", JSONObject().put("query", "Namecheap")))
        assertFalse(blocked.ok)
        assertTrue(blocked.text.contains("tool vault_use is off for this bot"))
        assertEquals(0, vault.useCalls)
        assertTrue(BotPermissions.TOOL_NAMES.contains(BotPermissions.VAULT_USE_TOOL))
        assertNull(BotPermissions.appForTool(BotPermissions.VAULT_USE_TOOL))

        val openBot = Bot(1, "Rook", "", "blue")
        val openVault = FakeVaultOps(listOf(entry), entry)
        val openWeb = FakeWeb(WebPageInfo("https://www.namecheap.com/login", "Sign in", "", hasPassword = true))
        val incogRunner = ToolRunner(
            memory = MemoryService(BotBackend(openBot), botId = 1),
            files = FileStore(java.nio.file.Files.createTempDirectory("p67i").toFile(), java.nio.file.Files.createTempDirectory("p67j").toFile()),
            vaultOps = openVault, web = openWeb, incognito = { true }
        )
        val incog = incogRunner.run(ToolCall("vault_use", JSONObject().put("query", "Namecheap")))
        assertFalse(incog.ok)
        assertTrue(incog.text.contains("Abliterated mode"))
        assertEquals(0, openVault.useCalls)
        assertEquals(0, openVault.secretCalls)
        assertEquals(0, openWeb.fillCalls)
    }

    @Test
    fun databaseVersionIs24AndWiringHasSchemaAndVersions() {
        val root = listOf(File("src/main"), File("app/src/main")).firstOrNull { it.exists() } ?: File(".")
        fun read(rel: String): String {
            val f = listOf(File(root, rel), File("app/src/main", rel), File("src/main", rel), File(rel)).firstOrNull { it.exists() }
            return f?.readText().orEmpty()
        }
        val db = read("java/com/corbin/pocketagent/MemoryDb.kt")
        assertTrue(db.contains("private const val VERSION = 32"))
        assertTrue(db.contains("ALTER TABLE vault_items ADD COLUMN bot_id"))
        assertTrue(db.contains("ALTER TABLE vault_items ADD COLUMN kind"))
        assertTrue(db.contains("ALTER TABLE vault_items ADD COLUMN name"))
        assertTrue(db.contains("ALTER TABLE vault_items ADD COLUMN last_used_at"))
        assertTrue(db.contains("CREATE TABLE IF NOT EXISTS vault_meta"))
        val vault = read("java/com/corbin/pocketagent/Vault.kt")
        for (word in listOf("Vault PIN needs at least 6 digits.", "Too many wrong tries. Vault is locked for one minute.", "Copy saved secret?", "Plain JSON export is refused", "Vault use: saved login on a page", "1Password handoff", "No 1Password credential is set.", "Lock now", "signing in to")) {
            assertTrue("Vault.kt missing $word", vault.contains(word))
        }
        val activity = read("java/com/corbin/pocketagent/VaultActivity.kt")
        assertTrue(activity.contains("VaultPinStore"))
        assertTrue(activity.contains("confirmCopySecret"))
        assertTrue(activity.contains("renderExportImportCard"))
        assertTrue(activity.contains("renderOnePasswordCard"))
        val tools = read("java/com/corbin/pocketagent/Tools.kt")
        assertTrue(tools.contains("\"vault_use\""))
        assertTrue(tools.contains("VaultRules.APPROVAL_LABEL"))
        assertTrue(tools.contains("vaultFillAndSignIn"))
        val agent = read("java/com/corbin/pocketagent/Agent.kt")
        assertTrue(agent.contains("vault_use"))
        val gradle = File("build.gradle.kts").takeIf { it.exists() }?.readText() ?: File("app/build.gradle.kts").readText()
        assertTrue(gradle.contains("versionCode = 100"))
        assertTrue(gradle.contains("versionName = \"1.75.0\""))
        val notes = ReleaseNotes.notes("1.61.0").joinToString(" ")
        assertTrue(notes.contains("1.61.0"))
        assertTrue(notes.contains("Vault"))
    }
}
