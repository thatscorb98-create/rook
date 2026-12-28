package com.corbin.pocketagent

import kotlinx.coroutines.runBlocking
import org.json.JSONObject
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Test
import java.io.File
import java.util.zip.GZIPInputStream

/** Piece 61: consent overlays stripped, partial helpers, step-limit answer, finish signal and no empty reply. */
class Piece61Test {
    private class FakeClient(private val onAsk: (List<ChatMessage>) -> String) : ModelClient() {
        override suspend fun chat(endpoint: Endpoint, system: String, messages: List<ChatMessage>): String = onAsk(messages)
    }

    private open class FakeWeb : WebOps {
        open var opened = 0
        override suspend fun open(url: String): PageInfo {
            opened++
            return PageInfo(url, "Title", "Example page text with enough words to read for the test. ".repeat(4), null)
        }
        override suspend fun readPage() = "URL: https://example.com\nTitle: Example\nText: Example page text with enough words to read for the test."
        override suspend fun click(target: String) = "Clicked"
        override suspend fun typeInto(field: String, text: String) = "Typed"
        override suspend fun scroll(direction: String) = "Scrolled $direction"
        override suspend fun waitFor(ms: Long?, text: String?) = "Waited"
        override suspend fun goBack() = "Back"
        override suspend fun describe() = "Page"
        override suspend fun uploadFile(field: String, file: File) = "Uploaded"
    }

    private fun endpoint() = Endpoint("custom", "Test", "http://localhost", "k", "m")
    private fun tool(name: String, args: String = "{}") = "{\"tool\":\"$name\",\"args\":$args}"
    private fun tmpDir() = java.nio.file.Files.createTempDirectory("p61").toFile()
    private fun runner(web: WebOps = FakeWeb(), team: TeamOps? = null, dir: File = tmpDir()) =
        ToolRunner(MemoryService(InMemoryBackend()), FileStore(dir, dir), web = web, team = team)

    private fun fixtureDir(): File {
        val candidates = listOf(
            File("desktop/test/fixtures/consent"),
            File("../desktop/test/fixtures/consent"),
            File("../../desktop/test/fixtures/consent")
        )
        return candidates.firstOrNull { it.isDirectory } ?: error("consent fixtures not found from " + File(".").absolutePath)
    }

    private fun snapshot(name: String): String {
        val file = File(fixtureDir(), "$name.html.gz")
        return GZIPInputStream(file.inputStream()).bufferedReader(Charsets.UTF_8).use { it.readText() }
    }

    @Test
    fun realConsentSnapshotsLoseOverlaysAndKeepPageText() {
        val checks = mapOf(
            "midas" to listOf("we and our partners may use cookies", "accept all", "cookie preferences"),
            "onetrust" to listOf("we value your privacy", "accept all cookies", "our site enables script"),
            "trustarc" to listOf("this site uses cookies and related technologies", "accept all"),
            "quantcast" to listOf("do not process my personal information", "quantcast - do not process"),
            "firestone" to listOf("this site uses cookies", "by continuing to browse our website", "cookie-consent-container")
        )
        for ((name, bad) in checks) {
            val text = BackgroundWeb.htmlToText(snapshot(name))
            val low = text.lowercase()
            for (phrase in bad) assertFalse("$name leaked consent text: $phrase", low.contains(phrase))
            assertFalse("$name still looks like a consent wall", Consent.looksLikeConsentWall(text))
            if (name != "onetrust") assertTrue("$name lost its real page content", text.length > 500)
        }
        assertTrue(BackgroundWeb.htmlToText(snapshot("midas")).contains("Midas"))
        assertTrue(BackgroundWeb.htmlToText(snapshot("quantcast")).contains("Book a Demo"))
        assertTrue(BackgroundWeb.htmlToText(snapshot("firestone")).lowercase().contains("firestone"))
    }

    @Test
    fun consentWallDetectionPrintUrlAndTextCleanup() {
        val wall = "We value your privacy\nWe and our partners use cookies. Accept All Reject All"
        assertTrue(Consent.looksLikeConsentWall(wall))
        assertEquals("", Consent.cleanText(wall))
        assertFalse(Consent.looksLikeConsentWall("Midas Auto Service, 1234 Euclid Ave. Standard oil change \$49.99. Open Monday to Saturday."))
        assertEquals("https://shop.test/a?print=1", Consent.withPrintParam("https://shop.test/a"))
        assertEquals("https://shop.test/a?x=1&print=1#top", Consent.withPrintParam("https://shop.test/a?x=1#top"))
        assertTrue(Consent.consentWallNote("https://shop.test/a").contains("could not read https://shop.test/a, consent wall"))
    }

    @Test
    fun openUrlTriesPrintViewAndSkipsARealConsentWall() = runBlocking {
        val printWeb = object : FakeWeb() {
            override suspend fun open(url: String): PageInfo {
                opened++
                if (url.contains("print=1")) return PageInfo(url, "Print view", "Midas Auto Service, 1234 Euclid Ave. Standard oil change \$49.99 and brakes from \$129.99.", null)
                return PageInfo(url, "Shop page", "We value your privacy. We and our partners use cookies. Accept All Reject All", null)
            }
        }
        val printRunner = runner(printWeb)
        val ok = printRunner.run(ToolCall("open_url", JSONObject().put("url", "https://shop.test/midas")))
        assertTrue(ok.ok)
        assertTrue(ok.text.contains("Midas Auto Service"))
        assertTrue(ok.text.contains("Standard oil change \$49.99"))
        assertFalse(ok.text.contains("We value your privacy"))
        assertEquals(2, printWeb.opened)

        val wallWeb = object : FakeWeb() {
            override suspend fun open(url: String): PageInfo = PageInfo(url, "Privacy", "We value your privacy. We use cookies. Accept All Reject All", null)
        }
        val wall = runner(wallWeb).run(ToolCall("open_url", JSONObject().put("url", "https://wall.test/shop")))
        assertFalse(wall.ok)
        assertTrue(wall.text.contains("consent wall"))
        assertFalse(wall.text.contains("We value your privacy"))
    }

    @Test
    fun helperStepCapAndProviderErrorReturnPartialResults() = runBlocking {
        var team: AgentTeam? = null
        team = AgentTeam(
            scope = this,
            memory = MemoryService(InMemoryBackend()),
            isNormal = true,
            runHelper = { name, _, _ ->
                if (name == "helper1") {
                    team!!.notePartial(name, "Midas Auto Service standard oil change \$49.99. Link: https://midas.example/oil")
                    throw ModelException("Scripted provider busy: rate limited")
                }
                if (name == "helper2") {
                    Agent.PARTIAL_PREFIX + "i hit my step limit. What I found so far:\n- Quantcast Garage oil change \$54.50. Link: https://quantcast.example/oil"
                } else {
                    "TrustArc Auto Care conventional oil change \$45.95. Link: https://trustarc.example/oil"
                }
            }
        )
        val t = team!!
        t.spawn("main", 0, "helper1", "check midas")
        t.spawn("main", 0, "helper2", "check quantcast")
        t.spawn("main", 0, "helper3", "check trustarc")
        val inbox = t.readInbox("main", 3000)
        assertTrue(inbox.contains("Helper 'helper1' returned a PARTIAL result (provider error: Scripted provider busy"))
        assertTrue(inbox.contains("Midas Auto Service standard oil change \$49.99"))
        assertTrue(inbox.contains("Helper 'helper2' returned a PARTIAL result"))
        assertTrue(inbox.contains("Quantcast Garage oil change \$54.50"))
        assertTrue(inbox.contains("Helper 'helper3' finished"))
        val block = t.reportBlock()
        assertTrue(block.contains("helper1: partial result —"))
        assertTrue(block.contains("helper2: partial result —"))
        assertTrue(block.contains("3 of 3 helpers came back with a real source."))
    }

    @Test
    fun stepLimitWritesAnswerOrPlainPartialWithUncheckedPages() = runBlocking {
        val web = object : FakeWeb() {
            override suspend fun open(url: String): PageInfo = PageInfo(url, "", "", "could not read $url, consent wall")
        }
        val client = FakeClient { msgs ->
            if (msgs.lastOrNull()?.content.orEmpty().startsWith("STEP BUDGET")) tool("open_url", "{\"url\":\"https://shop.test/midas\"}")
            else tool("open_url", "{\"url\":\"https://shop.test/midas\"}")
        }
        val out = Agent(client).run(listOf(endpoint()), 2, listOf(ChatMessage("user", "find shops")), runner(web), onStepStart = {}, onStepEnd = { _, _, _ -> }, retryDelayMs = 0L)
        assertTrue(out.startsWith(Agent.PARTIAL_PREFIX))
        val shown = Agent.visibleAnswer(out)
        assertTrue(shown.startsWith("i hit my step limit, so i am writing the answer now from what i already found."))
        assertTrue(shown.contains("What I could not check:"))
        assertTrue(shown.contains("https://shop.test/midas"))
        assertTrue(shown.contains("consent wall"))
        assertTrue(shown.trim().length > 40)

        val answerClient = FakeClient { msgs ->
            if (msgs.lastOrNull()?.content.orEmpty().startsWith("STEP BUDGET")) "Final answer at the cap: Midas oil change \$49.99. Link: https://shop.test/midas"
            else tool("open_url", "{\"url\":\"https://shop.test/midas\"}")
        }
        val final = Agent(answerClient).run(listOf(endpoint()), 1, listOf(ChatMessage("user", "find shops")), runner(), onStepStart = {}, onStepEnd = { _, _, _ -> }, retryDelayMs = 0L)
        assertTrue(final.startsWith("Final answer at the cap"))
        assertFalse(final.startsWith(Agent.PARTIAL_PREFIX))
    }

    @Test
    fun providerErrorAndEmptyReplyNeverReturnNothing() = runBlocking {
        var calls = 0
        val down = FakeClient { _ ->
            calls++
            if (calls == 1) tool("open_url", "{\"url\":\"https://shop.test/a\"}")
            else throw ModelException("Gemini error 503: busy")
        }
        val out = Agent(down).run(listOf(endpoint()), 4, listOf(ChatMessage("user", "find shops")), runner(), onStepStart = {}, onStepEnd = { _, _, _ -> }, retryDelayMs = 0L)
        assertTrue(out.startsWith(Agent.PARTIAL_PREFIX))
        assertTrue(Agent.visibleAnswer(out).contains("Example page text"))
        assertTrue(Agent.visibleAnswer(out).isNotBlank())

        var calls2 = 0
        val blank = FakeClient { _ ->
            calls2++
            if (calls2 == 1) tool("open_url", "{\"url\":\"https://shop.test/b\"}") else "   "
        }
        val empty = Agent(blank).run(listOf(endpoint()), 4, listOf(ChatMessage("user", "find shops")), runner(), onStepStart = {}, onStepEnd = { _, _, _ -> }, retryDelayMs = 0L)
        assertTrue(empty.startsWith(Agent.PARTIAL_PREFIX))
        assertTrue(Agent.visibleAnswer(empty).contains("Example page text"))

        val blankFinal = Agent(FakeClient { tool("final_answer", "{\"text\":\"\"}") })
            .run(listOf(endpoint()), 4, listOf(ChatMessage("user", "hi")), runner(), onStepStart = {}, onStepEnd = { _, _, _ -> }, retryDelayMs = 0L)
        assertTrue(Agent.visibleAnswer(blankFinal).trim().length > 10)
    }

    @Test
    fun planRunSetsBudgetAndFinalAnswerIsClearFinishSignal() = runBlocking {
        var spawns = 0
        val team = object : TeamOps {
            override suspend fun spawn(from: String, depth: Int, name: String, brief: String): String { spawns++; return "Started helper '$name'" }
            override suspend fun send(from: String, to: String, text: String) = "sent"
            override suspend fun readInbox(agent: String, waitMs: Long) = "Inbox is empty."
        }
        val runner = runner(team = team)
        val plan = runner.run(ToolCall("plan_run", JSONObject().put("helpers", 1).put("steps", 7)))
        assertTrue(plan.ok)
        assertEquals(7, runner.planSteps)
        assertTrue(plan.text.contains("1 helper attempt and 7 steps"))
        val first = runner.run(ToolCall("spawn_agent", JSONObject().put("name", "helper1").put("brief", "check a shop")))
        assertTrue(first.ok)
        val second = runner.run(ToolCall("spawn_agent", JSONObject().put("name", "helper2").put("brief", "check a shop")))
        assertFalse(second.ok)
        assertTrue(second.text.contains("plan allows 1 helper attempt and"))
        assertEquals(1, spawns)

        val web = FakeWeb()
        val out = Agent(FakeClient { tool("final_answer", "{\"text\":\"Done.\\n\\n| Shop | Price |\\n|---|---|\\n| Midas | \$49.99 |\"}") })
            .run(listOf(endpoint()), 5, listOf(ChatMessage("user", "find shops")), runner(web), onStepStart = {}, onStepEnd = { _, _, _ -> }, retryDelayMs = 0L)
        assertTrue(out.startsWith("Done."))
        assertTrue(out.contains("| Shop | Price |"))
        assertEquals(0, web.opened)
    }

    @Test
    fun personVoiceSaysCookieSkipAndHelperTroubleInPlainWords() {
        val wall = Consent.consentWallNote("https://shop.test/x")
        assertEquals("That shop's site wanted a cookie accept, i skipped it.", StepRules.resultLine("open_url", false, wall))
        assertEquals("that shop's site wanted a cookie accept, i skipped it", StepRules.resultNote(ToolCall("open_url", JSONObject().put("url", "https://shop.test/x")), false, wall))
        assertTrue(StepRules.helperSayNote("helper1", true, "partial: Midas \$49.99").contains("stopped early, so i used what it already found"))
        assertTrue(StepRules.label(ToolCall("plan_run", JSONObject().put("helpers", 3).put("steps", 12))).contains("Planning the job: up to 3 helpers and 12 steps"))
    }
}
