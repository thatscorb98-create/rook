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
import java.nio.file.Files

class Piece66Test {
    private fun tempDir(): File = Files.createTempDirectory("rook-p66").toFile()
    private fun call(name: String, args: String = "{}") = ToolCall(name, JSONObject(args))

    private class FakeApprovalStore : ApprovalStore {
        val rows = mutableListOf<ApprovalRecord>()
        private var next = 1L
        override fun addApproval(what: String, target: String, payload: String, made: Long): Long {
            val id = next++
            rows.add(ApprovalRecord(id, what, target, payload, "waiting", made, 0L))
            return id
        }
        override fun setApprovalStatus(id: Long, status: String, decided: Long) {
            val i = rows.indexOfFirst { it.id == id }
            if (i >= 0) rows[i] = rows[i].copy(status = status, decided = decided)
        }
        override fun waitingApprovals(): List<ApprovalRecord> = rows.filter { it.status == "waiting" }
        override fun approvals(): List<ApprovalRecord> = rows.toList()
    }

    private class BotBackend(private val bot: Bot) : MemoryBackend by InMemoryBackend() {
        override fun permissionBot(id: Long): Bot? = if (id == bot.id) bot else null
    }

    private class FakeWeb(private val pageUrl: String = "http://127.0.0.1:9396/form.html", var page: WebPageInfo = WebPageInfo(pageUrl, "DMV appointment form", "Name Email State")) : WebOps {
        val candidates = mutableListOf<WebActions.LocatorCandidate>()
        var clicked = mutableListOf<String>()
        var typed = mutableListOf<Pair<String, String>>()
        var selects = mutableListOf<Pair<String, String>>()
        var toggles = mutableListOf<Pair<String, Boolean>>()
        var signInWaits = 0
        var readCount = 0
        var snapshot: WebPageInfo? = WebPageInfo(pageUrl, "DMV appointment form", "Name Email State")
        var readAfterClick = false
        var screenshot: String? = "iVBORw0KGgo="

        override suspend fun open(url: String): PageInfo = PageInfo(url, page.title, page.text, null)
        override suspend fun readPage(): String {
            readCount++
            return WebActions.formatReadPage(page)
        }
        override suspend fun click(target: String): String { clicked.add(target); return "Clicked \"$target\"." }
        override suspend fun typeInto(field: String, text: String): String { typed.add(field to text); return "Typed into \"$field\"." }
        override suspend fun scroll(direction: String): String = "Scrolled the page."
        override suspend fun waitFor(ms: Long?, text: String?): String = "The page was ready."
        override suspend fun goBack(): String = "Went back a page."
        override suspend fun describe(): String = "Current screen:\n" + readPage()
        override suspend fun uploadFile(field: String, file: File): String = "Uploaded."
        override suspend fun snapshot(): WebPageInfo? = snapshot
        override suspend fun inspect(action: String, target: String): WebActions.LocatorResult? = WebActions.pickLocator(candidates, target)
        override suspend fun exactClick(target: String): String {
            clicked.add(target)
            if (readAfterClick) { page = page.copy(text = "Open today until 6 pm."); snapshot = page }
            return "Clicked \"$target\"."
        }
        override suspend fun exactTypeInto(field: String, text: String): String { typed.add(field to text); return "Typed into \"$field\"." }
        override suspend fun selectOption(field: String, option: String): String { selects.add(field to option); return "Picked \"$option\" in \"$field\"." }
        override suspend fun toggleCheckbox(field: String, checked: Boolean): String { toggles.add(field to checked); return "Ticked \"$field\"." }
        override suspend fun screenshotPng(): String? = screenshot
        override suspend fun askUserSignIn(): Boolean { signInWaits++; snapshot = snapshot?.copy(hasPassword = false); return true }
    }

    private fun runner(web: WebOps = FakeWeb(), bot: Bot = Bot(1, "Rook", "", "blue", false, 0L), vision: Boolean = true): Pair<ToolRunner, MemoryService> {
        val dir = tempDir()
        val memory = MemoryService(BotBackend(bot), botId = bot.id)
        val tools = ToolRunner(
            memory = memory,
            files = FileStore(dir, dir),
            web = web,
            hasVision = { vision }
        )
        return tools to memory
    }

    @After
    fun clearGate() { ApprovalBridge.gate = null; ApprovalBridge.autoApprove = false; WebActionJournal.clear() }

    @Test
    fun locatorOrderAndHonestFailures() {
        val email = WebActions.LocatorCandidate(1, label = "Email", aria = "Email address", placeholder = "you@example.com", name = "email", id = "email")
        val other = WebActions.LocatorCandidate(2, label = "Name", placeholder = "Your name", name = "name", id = "name")
        val css = WebActions.LocatorCandidate(3, label = "State", name = "state", id = "state", cssMatch = false)
        val list = listOf(email, other, css)
        // Visible label wins over aria, placeholder, name and id.
        assertEquals(1, WebActions.pickLocator(list, "Email").candidate?.rid)
        assertEquals("label", WebActions.pickLocator(list, "email").tier)
        // Aria label is next.
        val ariaOnly = WebActions.LocatorCandidate(4, aria = "Zip code", name = "zip")
        assertEquals(4, WebActions.pickLocator(list + ariaOnly, "Zip code").candidate?.rid)
        // Placeholder, name, id, then CSS.
        assertEquals(2, WebActions.pickLocator(list, "Your name").candidate?.rid)
        assertEquals(2, WebActions.pickLocator(list, "name").candidate?.rid)
        assertEquals(1, WebActions.pickLocator(list, "email").candidate?.rid)
        assertEquals(3, WebActions.pickLocator(listOf(email, other, css.copy(cssMatch = true)), "#state").candidate?.rid)
        // Not found is a plain failure, never a guessed position.
        val missing = WebActions.pickLocator(list, "Fax")
        assertFalse(missing.found)
        assertFalse(missing.many)
        assertNull(missing.candidate)
        // Many matches is a plain failure too.
        val dup = WebActions.LocatorCandidate(5, label = "Email", name = "email2")
        val many = WebActions.pickLocator(list + dup, "Email")
        assertTrue(many.found)
        assertTrue(many.many)
        assertEquals(2, many.count)
        assertNull(many.candidate)
        assertTrue(WebActions.notFound("the email box").contains("i couldn't find the email box on that page"))
        assertTrue(WebActions.manyMatch("the email box").contains("more than one"))
    }

    @Test
    fun everyDangerousWordStops() {
        val words = listOf("pay", "buy", "submit", "send", "order", "book", "confirm", "delete", "unsubscribe", "post")
        for (w in words) {
            val reason = WebActions.stopReason("click", "Click to ${w.uppercase()} now", WebActions.ActionDetail(elementType = "button"))
            assertTrue("dangerous word must stop: $w", reason.isNotEmpty())
            assertTrue("danger word list includes $w", WebActions.DANGER_WORDS.contains(w))
        }
        assertTrue(WebActions.stopReason("click", "Submit application", WebActions.ActionDetail(elementType = "submit")).contains("submitting a form"))
        assertTrue(WebActions.stopReason("click", "Continue", WebActions.ActionDetail(elementType = "button", inForm = true)).contains("submitting a form"))
        assertTrue(WebActions.stopReason("open_url", "https://shop.example/checkout").contains("payment page"))
        assertTrue(WebActions.stopReason("type_into", "Card number", WebActions.ActionDetail(page = WebPageInfo("http://x/cart", "Cart", ""))).isNotEmpty())
        assertEquals("", WebActions.stopReason("click", "Continue", WebActions.ActionDetail(elementType = "button")))
        assertEquals("", WebActions.stopReason("click", "Show pickup hours", WebActions.ActionDetail(elementType = "button")))
    }

    @Test
    fun approvalCardIsACleanReadableList() {
        val page = WebPageInfo("http://127.0.0.1:9396/permit.html", "Cedar Park Permit", "Annual picnic shelter permit")
        val copy = WebActions.approvalDetails(
            "click", "Pay \$25", page,
            listOf(WebActions.TypedValue("Name", "Corbin"), WebActions.TypedValue("Email", "corbin@example.com")),
            "paying or buying on the page"
        )
        assertTrue(copy.detail.contains("Page: Cedar Park Permit"))
        assertTrue(copy.detail.contains("Address: http://127.0.0.1:9396/permit.html"))
        assertTrue(copy.detail.contains("Button: Pay \$25"))
        assertTrue(copy.detail.contains("Name: Corbin"))
        assertTrue(copy.detail.contains("Email: corbin@example.com"))
        assertFalse(copy.detail.contains("{"))
        assertFalse(copy.detail.contains("args"))
    }

    @Test
    fun toolRunnerFillsFormAndReadsChangedPage() = runBlocking {
        val web = FakeWeb()
        web.candidates.addAll(listOf(
            WebActions.LocatorCandidate(1, label = "Name", name = "name", id = "name", elementType = "text", inForm = true),
            WebActions.LocatorCandidate(2, label = "Email", name = "email", id = "email", elementType = "email", inForm = true),
            WebActions.LocatorCandidate(3, label = "State", name = "state", id = "state", elementType = "select-one", inForm = true),
            WebActions.LocatorCandidate(4, label = "I agree to the rules", name = "agree", id = "agree", elementType = "checkbox", inForm = true),
            WebActions.LocatorCandidate(5, label = "Show pickup hours", elementType = "button")
        ))
        web.readAfterClick = true
        val (tools, _) = runner(web)
        assertTrue(tools.run(call("type_into", """{"field":"Name","text":"Corbin"}""")).ok)
        assertTrue(tools.run(call("type_into", """{"field":"Email","text":"corbin@example.com"}""")).ok)
        assertTrue(tools.run(call("select_option", """{"field":"State","option":"Ohio"}""")).ok)
        assertTrue(tools.run(call("toggle_checkbox", """{"field":"I agree to the rules","checked":true}""")).ok)
        assertTrue(tools.run(call("click", """{"target":"Show pickup hours"}""")).ok)
        val after = tools.run(call("read_page"))
        assertTrue(after.ok)
        assertTrue(after.text.contains("Open today until 6 pm."))
        assertEquals(listOf("Name" to "Corbin", "Email" to "corbin@example.com"), web.typed)
        assertEquals(listOf("State" to "Ohio"), web.selects)
        assertEquals(listOf("I agree to the rules" to true), web.toggles)
        assertEquals(listOf("Show pickup hours"), web.clicked)
        assertTrue(tools.webActionLog.any { it.action == "type_into" && it.ok })
        assertTrue(tools.webActionLog.any { it.action == "read_page" && it.line.contains("Open today until 6 pm.") })
        assertTrue(WebActionJournal.snapshotJson().contains("read_page"))
    }

    @Test
    fun notFoundAndManyMatchFailWithoutClicking() = runBlocking {
        val web = FakeWeb()
        web.candidates.add(WebActions.LocatorCandidate(1, label = "Name", name = "name", elementType = "text"))
        val (tools, _) = runner(web)
        val missing = tools.run(call("type_into", """{"field":"Email","text":"x@example.com"}"""))
        assertFalse(missing.ok)
        assertTrue(missing.text.contains("i couldn't find the email box"))
        assertTrue(web.typed.isEmpty())
        val noButton = tools.run(call("click", """{"target":"Pay now"}"""))
        assertFalse(noButton.ok)
        assertTrue(noButton.text.contains("i couldn't find"))
        assertTrue(web.clicked.isEmpty())
        web.candidates.add(WebActions.LocatorCandidate(2, label = "Name", name = "name2", elementType = "text"))
        val many = tools.run(call("type_into", """{"field":"Name","text":"Corbin"}"""))
        assertFalse(many.ok)
        assertTrue(many.text.contains("more than one"))
        assertTrue(web.typed.isEmpty())
    }

    @Test
    fun dangerousClickNeedsApprovalAndDenyCancels() = runBlocking {
        val web = FakeWeb()
        web.candidates.add(WebActions.LocatorCandidate(1, label = "Pay 25", elementType = "button"))
        val dir = tempDir()
        val bot = Bot(1, "Rook", "", "blue", false, 0L)
        val memory = MemoryService(BotBackend(bot), botId = 1)
        val tools = ToolRunner(memory = memory, files = FileStore(dir, dir), web = web)
        val store = FakeApprovalStore()
        ApprovalBridge.gate = ApprovalGate(store, { false }, { 10L }) { _, _ -> false }
        val denied = tools.run(call("click", """{"target":"Pay 25"}"""))
        assertFalse(denied.ok)
        assertTrue(denied.text.contains("You said no, so I didn't click \"Pay 25\"."))
        assertTrue(web.clicked.isEmpty())
        assertEquals("web_action", ApprovalPayload.tool(store.rows.single().payload))
        assertTrue(ApprovalPayload.detail(store.rows.single().payload).contains("Button: Pay 25"))
        assertTrue(tools.webActionLog.any { !it.ok && it.line.contains("You said no") })
    }

    @Test
    fun approvedDangerousClickRunsAfterYes() = runBlocking {
        val web = FakeWeb()
        web.candidates.add(WebActions.LocatorCandidate(1, label = "Pay 25", elementType = "button"))
        val dir = tempDir()
        val bot = Bot(1, "Rook", "", "blue", false, 0L)
        val tools = ToolRunner(memory = MemoryService(BotBackend(bot), botId = 1), files = FileStore(dir, dir), web = web)
        val store = FakeApprovalStore()
        ApprovalBridge.gate = ApprovalGate(store, { false }, { 10L }) { _, _ -> true }
        val ok = tools.run(call("click", """{"target":"Pay 25"}"""))
        assertTrue(ok.ok)
        assertEquals(listOf("Pay 25"), web.clicked)
        assertEquals("approved", store.rows.single().status)
    }

    @Test
    fun permissionGateBlocksBrowserTools() = runBlocking {
        val web = FakeWeb()
        val bot = Bot(2, "Scout", "Research", "green", false, 0L, denyTools = "click")
        val (tools, _) = runner(web, bot)
        val blocked = tools.run(call("click", """{"target":"Continue"}"""))
        assertFalse(blocked.ok)
        assertTrue(blocked.text.contains("Blocked for Scout"))
        assertTrue(web.clicked.isEmpty())
        // A bot without browser permission cannot open a page either.
        val noWeb = Bot(3, "Helper", "", "blue", false, 0L, denyTools = "open_url")
        val (tools2, _) = runner(web, noWeb)
        val blockedOpen = tools2.run(call("open_url", """{"url":"http://127.0.0.1:9396/form.html"}"""))
        assertFalse(blockedOpen.ok)
        assertTrue(blockedOpen.text.contains("Blocked for Helper"))
    }

    @Test
    fun signInHandoffWaitsOnceAndContinues() = runBlocking {
        val web = FakeWeb()
        web.page = WebPageInfo("http://127.0.0.1:9396/signin.html", "Portal sign in", "Sign in to continue", hasPassword = true)
        web.snapshot = web.page
        val (tools, _) = runner(web)
        val r = tools.run(call("open_url", """{"url":"http://127.0.0.1:9396/signin.html"}"""))
        assertTrue(r.ok)
        assertTrue(r.text.contains("You signed in."))
        assertEquals(1, web.signInWaits)
        assertTrue(tools.webActionLog.any { it.action == "wait_for_sign_in" })
        assertTrue(tools.webActionLog.any { it.action == "sign_in_done" })
        assertTrue(WebActions.SIGN_IN_PROMPT == "i need you to sign in, i'll wait")
        // A second call on the same page does not ask again.
        tools.run(call("read_page"))
        assertEquals(1, web.signInWaits)
    }

    @Test
    fun captchaStopsPlainlyAndScreenshotHonoursVision() = runBlocking {
        val web = FakeWeb()
        web.snapshot = WebPageInfo("http://127.0.0.1:9396/form.html", "Form", "check", hasCaptcha = true)
        val (tools, _) = runner(web)
        val stopped = tools.run(call("click", """{"target":"Continue"}"""))
        assertFalse(stopped.ok)
        assertTrue(stopped.text.contains("captcha", ignoreCase = true))
        assertTrue(web.clicked.isEmpty())
        val web2 = FakeWeb()
        val (noVision, _) = runner(web2, vision = false)
        val plain = noVision.run(call("screenshot"))
        assertFalse(plain.ok)
        assertEquals("this bot's model can't look at pictures.", plain.text)
        val (vision, _) = runner(web2, vision = true)
        val shot = vision.run(call("screenshot"))
        assertTrue(shot.ok)
        assertEquals(1, shot.attachments.size)
        assertEquals("image/png", shot.attachments.single().mime)
    }

    @Test
    fun narrationUsesPersonVoiceAndNoSelectors() {
        val lines = listOf(
            WebActions.narration("open_url", mapOf("url" to "https://dmv.ohio.gov/appointments")),
            WebActions.narration("type_into", mapOf("field" to "Name", "text" to "Corbin")),
            WebActions.narration("type_into", mapOf("field" to "Email", "text" to "c@example.com")),
            WebActions.narration("click", mapOf("target" to "Show pickup hours")),
            WebActions.narration("select_option", mapOf("field" to "State", "option" to "Ohio")),
            WebActions.narration("toggle_checkbox", mapOf("field" to "I agree", "checked" to "true")),
            WebActions.narration("screenshot")
        )
        assertEquals("opening the appointments page", lines[0])
        assertEquals("typing your name in the name box", lines[1])
        assertEquals("typing your email", lines[2])
        assertTrue(lines[3].lowercase().contains("show pickup hours"))
        for (l in lines) {
            assertFalse("no selectors or JSON in narration: $l", l.contains("{") || l.contains("#") || l.contains("http"))
        }
        assertTrue(WebActions.WEB_TOOLS.containsAll(listOf("click", "type_into", "select_option", "toggle_checkbox", "scroll", "wait_for", "go_back", "read_page", "describe_screen", "screenshot", "open_url")))
    }

    @Test
    fun versionAndReleaseNotesUpdated() {
        val notes = ReleaseNotes.notes("1.62.0")
        assertTrue(notes.isNotEmpty())
        assertTrue(notes.joinToString(" ").contains("1.62.0"))
        val gradle = File("build.gradle.kts").readText()
        assertTrue(gradle.contains("versionCode = 105"))
        assertTrue(gradle.contains("versionName = \"1.80.0\""))
    }
}
