package com.corbin.pocketagent

import kotlinx.coroutines.runBlocking
import org.json.JSONObject
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Test
import java.io.File

class Piece57Test {
    private fun call(name: String, args: String = "{}", note: String = "") =
        ToolCall(name, JSONObject(args), note = note)

    private fun ep(provider: String, name: String) = Endpoint(provider, name, "http://localhost", "k", "m")

    private class ScriptedClient(private val replies: MutableList<String>) : ModelClient() {
        val systemSeen = mutableListOf<String>()
        override suspend fun chat(endpoint: Endpoint, system: String, messages: List<ChatMessage>): String {
            systemSeen.add(system)
            return replies.removeAt(0)
        }
    }

    private class StubWeb : WebOps {
        override suspend fun open(url: String) = PageInfo(url, "Shops", "small auto repair shops", null)
        override suspend fun readPage() = "URL: https://example.com/shops\nText: shops"
        override suspend fun click(target: String) = "Clicked"
        override suspend fun typeInto(field: String, text: String) = "Typed"
        override suspend fun scroll(direction: String) = "Scrolled"
        override suspend fun waitFor(ms: Long?, text: String?) = "Waited"
        override suspend fun goBack() = "Back"
        override suspend fun describe() = "Page"
        override suspend fun uploadFile(field: String, file: File) = "Uploaded"
    }

    @Test
    fun normalMultiStepRunPostsFirstPersonNotesAndZeroMachineText(): Unit = runBlocking {
        val replies = mutableListOf(
            """{"tool":"open_url","args":{"url":"https://example.com/shops"},"note":"Let me look up the shops around Cleveland"}""",
            """{"tool":"open_url","args":{"url":"https://example.com/more"},"note":"checking one more shop site"}""",
            """{"tool":"remember","args":{"text":"Cleveland shops list"},"note":"saving that for you"}""",
            "Here are the shops. I put the table in the file."
        )
        val notes = mutableListOf<String>()
        val details = mutableListOf<String>()
        val dir = java.nio.file.Files.createTempDirectory("p57").toFile()
        val tools = ToolRunner(MemoryService(InMemoryBackend()), FileStore(dir, dir), web = StubWeb())
        val out = Agent(ScriptedClient(replies)).run(
            endpoints = listOf(ep("gemini", "Gemini")),
            maxSteps = 8,
            history = listOf(ChatMessage("user", "find shops in Cleveland")),
            tools = tools,
            system = "s",
            onStepStart = { },
            onStepEnd = { _, _, _ -> },
            onStepDetail = { _, _, raw -> details.add(raw) },
            onStepNote = { n -> notes.add(n) }
        )
        assertTrue(out.startsWith("Here are the shops."))
        assertEquals(
            listOf(
                "let me look up the shops around cleveland",
                "saving that for you"
            ),
            notes.filter { it.isNotEmpty() }
        )
        for (n in notes) {
            assertEquals(n.lowercase(), n)
            assertFalse(Regex("[{}]|web_search|open_url|make_file|https?://|delegat", RegexOption.IGNORE_CASE).containsMatchIn(n))
        }
        assertTrue(details.isNotEmpty())
        assertTrue(details.first().contains("\"tool\":\"open_url\""))
        dir.deleteRecursively()
        Unit
    }

    @Test
    fun helperCallsAreNarratedAsAskingAndReportingBackNeverDelegat() {
        val plan = StepRules.planNotes(
            listOf(
                StepRules.NoteStep(
                    call("spawn_agent", """{"name":"helper2","brief":"check the opening hours"}"""),
                    true, "Helper started"
                ),
                StepRules.NoteStep(
                    call("read_inbox"),
                    true, "From helper2: two of them are closed on sundays.\nLink: https://example.com"
                )
            )
        )
        assertEquals(2, plan.size)
        assertEquals("i'm asking helper 2 to check the opening hours", plan[0].note)
        assertEquals("helper 2 says two of them are closed on sundays", plan[1].note)
        for (p in plan) assertFalse(p.note.contains("delegat", ignoreCase = true))
    }

    @Test
    fun missingHelperIsReplacedByMainBotInPlainWords() {
        val missing = StepRules.resultNote(
            call("spawn_agent", """{"name":"helper1","brief":"check hours"}"""), false,
            "Helpers are not available here. The main bot does this part itself instead.", true
        )
        assertEquals("no helper for that, i'll do it", missing)
        val missingBot = StepRules.resultNote(
            call("delegate_to_bot", """{"bot":"Scout","task":"check hours"}"""), false,
            "No active helper bot named \"Scout\" is available.", true
        )
        assertEquals("no helper for that, i'll do it", missingBot)
        assertFalse(missing.contains("delegat", ignoreCase = true))
    }

    @Test
    fun failedStepReadsAsPlainSentence() {
        assertEquals(
            "that hit a wall, so i'm trying another way",
            StepRules.resultNote(call("open_url", """{"url":"https://example.com"}"""), false, "Error: HTTP 404")
        )
        assertEquals("Helper started", "Helper started")
    }

    @Test
    fun mergeRuleKeepsAtMostOneNoteForSeveralCallsInARow() {
        val steps = listOf(
            StepRules.NoteStep(call("web_search", """{"query":"a"}""", "let me search for shops"), true, "Found 3 results"),
            StepRules.NoteStep(call("web_search", """{"query":"b"}""", "checking more shops"), true, "Found 4 results"),
            StepRules.NoteStep(call("open_url", """{"url":"https://a.com"}""", "opening a shop site"), true, "Title: A"),
            StepRules.NoteStep(call("web_search", """{"query":"c"}""", "one more search"), true, "Found 2 results"),
            StepRules.NoteStep(call("make_file", """{"name":"shops.md"}""", "writing this up for you"), true, "Saved")
        )
        val plan = StepRules.planNotes(steps)
        assertEquals(1, plan.count { it.index <= 3 })
        assertEquals(2, plan.size)
        assertEquals("let me search for shops", plan[0].note)
        assertEquals("writing this up for you", plan[1].note)
        assertEquals("looking that up", StepRules.progressNote(call("web_search", """{"query":"x"}""")))
        assertEquals("i'm asking helper 2 to check hours", StepRules.progressNote(call("spawn_agent", """{"name":"helper2","brief":"check hours"}""")))
    }

    @Test
    fun phoneAndDesktopNoteWordingMatchesForSameStepList() {
        // Mirrors exactly desktop/test/piece57.test.js.
        val steps = listOf(
            StepRules.NoteStep(call("web_search", """{"query":"shops"}""", "let me look up the shops around cleveland"), true, "Found 3 results"),
            StepRules.NoteStep(call("web_search", """{"query":"hourly"}""", "checking hours"), true, "Found 3 results"),
            StepRules.NoteStep(call("spawn_agent", """{"name":"helper2","brief":"check the opening hours"}"""), true, "Helper started"),
            StepRules.NoteStep(call("read_inbox"), true, "From helper2: two of them are closed on sundays"),
            StepRules.NoteStep(call("make_file", """{"name":"shops.md"}"""), true, "Saved")
        )
        assertEquals(
            listOf(
                "let me look up the shops around cleveland",
                "i'm asking helper 2 to check the opening hours",
                "helper 2 says two of them are closed on sundays",
                "writing this up for you"
            ),
            StepRules.planNotes(steps).map { it.note }
        )
    }
}
