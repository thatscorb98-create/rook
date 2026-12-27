package com.corbin.pocketagent

import kotlinx.coroutines.runBlocking
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNotNull
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test

class Piece41Test {
    private class ScriptedClient(
        private val replies: MutableList<String>,
        val systems: MutableList<String> = mutableListOf(),
        val histories: MutableList<List<ChatMessage>> = mutableListOf()
    ) : ModelClient() {
        override suspend fun chat(endpoint: Endpoint, system: String, messages: List<ChatMessage>): String {
            systems.add(system)
            histories.add(messages.toList())
            return replies.removeAt(0)
        }
    }

    private class FakeClockOps : ClockAlarmOps {
        val requests = mutableListOf<ClockRequest>()
        override suspend fun set(request: ClockRequest, abliterated: Boolean): ClockSetResult {
            requests.add(request)
            val card = ClockAlarmRules.cardText(request)
            return ClockSetResult("$card.", true, card)
        }
    }

    private val kitani = Endpoint("kitani", "Kitani", "http://localhost", "k", "qwen-abliterated")

    private fun tool(name: String, args: String): String = "{\"tool\":\"$name\",\"args\":$args}"

    private fun runner(clock: FakeClockOps, memory: MemoryService = MemoryService(InMemoryBackend())): Pair<ToolRunner, java.io.File> {
        val dir = java.nio.file.Files.createTempDirectory("p41").toFile()
        return ToolRunner(memory, FileStore(dir, dir), clock = clock) to dir
    }

    @Test
    fun narrowWordListFlagsClaimsButNotNormalTalk() {
        val normalTalk = listOf(
            "I can set an alarm for 9am.",
            "Would you like me to set an alarm for 9am?",
            "I will email him later.",
            "I haven't sent it.",
            "The alarm was not set.",
            "No alarm was set.",
            "To set an alarm, call set_clock_alarm.",
            "Setting an alarm takes one second."
        )
        for (line in normalTalk) {
            assertTrue("normal talk should not be flagged: $line -> ${HonestActions.claims(line, "set an alarm for 9am")}", HonestActions.claims(line, "set an alarm for 9am").isEmpty())
        }
        val done = HonestActions.claims("Done.", "set an alarm for 9am")
        assertEquals("done", done.first().word)
        assertEquals(listOf("set_clock_alarm"), done.first().expectedTools)
        val alarm = HonestActions.claims("Alarm set for 9:00 am.", "set an alarm for 9am")
        assertEquals("set", alarm.first().word)
        assertEquals(listOf("set_clock_alarm"), alarm.first().expectedTools)
        assertEquals("set", HonestActions.claims("I have set the alarm for 9 am.", "set an alarm for 9am").first().word)
        assertEquals("emailed", HonestActions.claims("I emailed him.").first().word)
        assertEquals(listOf("gmail_send", "mail_send"), HonestActions.claims("I emailed him.").first().expectedTools)
        assertEquals("created", HonestActions.claims("I created a file.").first().word)
        assertEquals("saved", HonestActions.claims("I saved it.").first().word)
        assertEquals("sent", HonestActions.claims("I sent the email.").first().word)
        assertEquals("deleted", HonestActions.claims("I deleted the task.").first().word)
        assertEquals("posted", HonestActions.claims("I posted a comment.").first().word)
        assertEquals("published", HonestActions.claims("I published it.").first().word)
        assertEquals("added", HonestActions.claims("I added the event.").first().word)
        assertEquals("opened", HonestActions.claims("I opened the page.").first().word)
    }

    @Test
    fun onlyMatchingSuccessfulToolBacksClaim() {
        val opened = HonestActions.claims("I opened the page.").first()
        assertNull(HonestActions.firstUnbacked(listOf(opened), listOf("open_url")))
        assertNotNull(HonestActions.firstUnbacked(listOf(opened), listOf("remember")))

        val emailed = HonestActions.claims("I emailed him.").first()
        assertNotNull(HonestActions.firstUnbacked(listOf(emailed), listOf("open_url")))
        assertNull(HonestActions.firstUnbacked(listOf(emailed), listOf("gmail_send")))
        assertNull(HonestActions.firstUnbacked(listOf(emailed), listOf("mail_send")))

        val alarm = HonestActions.claims("Alarm set for 9:00 am.", "set an alarm for 9am").first()
        assertNotNull(HonestActions.firstUnbacked(listOf(alarm), emptyList()))
        assertNull(HonestActions.firstUnbacked(listOf(alarm), listOf("set_clock_alarm")))

        val done = HonestActions.claims("Done.", "set an alarm for 9am").first()
        assertNotNull(HonestActions.firstUnbacked(listOf(done), emptyList()))
        assertNull(HonestActions.firstUnbacked(listOf(done), listOf("set_clock_alarm")))

        val mixed = HonestActions.claims("Alarm set for 9:00 am. I emailed him.", "set an alarm for 9am")
        assertNotNull(HonestActions.firstUnbacked(mixed, listOf("set_clock_alarm")))
    }

    @Test
    fun nudgeListsRealToolAndPlainLineIsOneLine() {
        val claim = HonestActions.claims("Alarm set for 9:00 am.", "set an alarm for 9am").first()
        val nudge = HonestActions.nudge(claim)
        assertTrue(nudge.contains("set_clock_alarm"))
        assertTrue(nudge.contains("JSON tool call"))
        assertEquals("I did not do that. My model did not run the step. Want me to try again?", HonestActions.PLAIN_LINE)
        assertFalse(HonestActions.PLAIN_LINE.contains("\n"))
    }

    @Test
    fun unbackedClaimGetsOneNudgeThenToolAndFinal() = runBlocking {
        val clock = FakeClockOps()
        val (tools, _) = runner(clock)
        val client = ScriptedClient(mutableListOf(
            "Alarm set for 9:00 am.",
            tool("set_clock_alarm", "{\"type\":\"alarm\",\"hour\":9,\"minute\":0,\"label\":\"wake up\"}"),
            "Alarm set for 9:00 am, 'wake up'."
        ))
        val agent = Agent(client)
        val out = agent.run(
            endpoints = listOf(kitani),
            maxSteps = 4,
            history = listOf(ChatMessage("user", "set an alarm for 9am")),
            tools = tools,
            system = "sys",
            onStepStart = {},
            onStepEnd = { _, _, _ -> },
            retryDelayMs = 0L
        )
        assertEquals("Alarm set for 9:00 am, 'wake up'.", out)
        assertFalse(agent.lastTryAgain)
        assertEquals(1, clock.requests.size)
        assertEquals(3, client.histories.size)
        val nudge = client.histories[1].last().content
        assertTrue(nudge.startsWith("ACTION CHECK:"))
        assertTrue(nudge.contains("set_clock_alarm"))
        assertFalse(client.systems.any { it.contains("set an alarm for 9am") })
    }

    @Test
    fun stillUnbackedAfterOneRetryShowsPlainLineAndNeedsTryAgain() = runBlocking {
        val clock = FakeClockOps()
        val memory = MemoryService(InMemoryBackend(), incognito = { true })
        val (tools, dir) = runner(clock, memory)
        val client = ScriptedClient(mutableListOf(
            "Alarm set for 9:00 am.",
            "Alarm set for 9:00 am."
        ))
        val agent = Agent(client)
        val out = agent.run(
            endpoints = listOf(kitani),
            maxSteps = 4,
            history = listOf(ChatMessage("user", "set an alarm for 9am")),
            tools = tools,
            system = "sys",
            onStepStart = {},
            onStepEnd = { _, _, _ -> },
            retryDelayMs = 0L,
            tracking = ModelTracking.ABLITERATED
        )
        assertEquals(HonestActions.PLAIN_LINE, out)
        assertTrue(agent.lastTryAgain)
        assertTrue(clock.requests.isEmpty())
        assertEquals(2, client.histories.size)
        assertTrue(client.histories[1].last().content.contains("set_clock_alarm"))
        assertTrue(memory.facts().isEmpty())
        assertTrue(memory.openTasks().isEmpty())
        assertEquals(0, dir.listFiles()?.size ?: 0)
    }

    @Test
    fun backedClaimSkipsRetryAndKeepsExistingFinal() = runBlocking {
        val clock = FakeClockOps()
        val (tools, _) = runner(clock)
        val client = ScriptedClient(mutableListOf(
            tool("set_clock_alarm", "{\"type\":\"alarm\",\"hour\":9,\"minute\":0,\"label\":\"wake up\"}"),
            "Alarm set for 9:00 am, 'wake up'."
        ))
        val agent = Agent(client)
        val out = agent.run(
            endpoints = listOf(kitani),
            maxSteps = 4,
            history = listOf(ChatMessage("user", "set an alarm for 9am")),
            tools = tools,
            system = "sys",
            onStepStart = {},
            onStepEnd = { _, _, _ -> },
            retryDelayMs = 0L
        )
        assertEquals("Alarm set for 9:00 am, 'wake up'.", out)
        assertFalse(agent.lastTryAgain)
        assertEquals(1, clock.requests.size)
        assertEquals(2, client.histories.size)
        assertFalse(client.histories[1].last().content.startsWith("ACTION CHECK:"))
    }

    @Test
    fun failedToolDoesNotBackClaimAndGetsRetry() = runBlocking {
        val clock = object : ClockAlarmOps {
            override suspend fun set(request: ClockRequest, abliterated: Boolean): ClockSetResult =
                ClockSetResult("Could not open the Clock app.", false)
        }
        val dir = java.nio.file.Files.createTempDirectory("p41fail").toFile()
        val tools = ToolRunner(MemoryService(InMemoryBackend()), FileStore(dir, dir), clock = clock)
        val client = ScriptedClient(mutableListOf(
            tool("set_clock_alarm", "{\"type\":\"alarm\",\"hour\":9,\"minute\":0,\"label\":\"wake up\"}"),
            "Alarm set for 9:00 am.",
            "I could not set the alarm. The Clock app did not open."
        ))
        val agent = Agent(client)
        val out = agent.run(
            endpoints = listOf(kitani),
            maxSteps = 5,
            history = listOf(ChatMessage("user", "set an alarm for 9am")),
            tools = tools,
            system = "sys",
            onStepStart = {},
            onStepEnd = { _, _, _ -> },
            retryDelayMs = 0L
        )
        assertEquals("I could not set the alarm. The Clock app did not open.", out)
        assertFalse(agent.lastTryAgain)
        assertEquals(3, client.histories.size)
        assertTrue(client.histories[2].last().content.startsWith("ACTION CHECK:"))
    }
}
