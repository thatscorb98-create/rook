package com.corbin.pocketagent

import kotlinx.coroutines.runBlocking
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNotNull
import org.junit.Assert.assertTrue
import org.junit.Test
import java.io.File

class Piece48Test {
    private class FakeClient(private val onAsk: (String, List<ChatMessage>) -> String) : ModelClient() {
        var lastSystem: String = ""
        override suspend fun chat(endpoint: Endpoint, system: String, messages: List<ChatMessage>): String {
            lastSystem = system
            return onAsk(system, messages)
        }
    }

    private class PauseStore(private val base: FakeRoutineStore, val paused: MutableSet<Long>) : RoutineStore by base {
        override fun isBotPaused(botId: Long): Boolean = botId in paused
    }

    @Test
    fun templatesListHasAllSixReadyMadeBots() {
        assertEquals(listOf("Blank", "Researcher", "Writer", "Coder", "Planner", "Errand runner"), BotTemplates.ALL.map { it.label })
        assertEquals(6, BotTemplates.ALL.size)
        val ready = BotTemplates.ALL.filter { it.key != "blank" }
        assertTrue(ready.all { it.job.isNotBlank() && it.instructions.isNotBlank() && it.color.isNotBlank() && it.model.isNotBlank() })
        assertTrue(ready.all { it.denyTools.isNotEmpty() })
        assertEquals("blank", BotTemplates.byKey("missing").key)
        assertTrue(BotTemplates.NO_SECRETS_LINE.contains("No keys") && BotTemplates.NO_SECRETS_LINE.contains("no chats") && BotTemplates.NO_SECRETS_LINE.contains("no memory") && BotTemplates.NO_SECRETS_LINE.contains("no Vault values"))
        assertEquals("This bot is paused.", BotPauseRules.CHAT_LINE)
        assertEquals("Resume", BotPauseRules.RESUME)
        assertEquals("Pause bot", BotPauseRules.PAUSE)
        assertEquals("Paused", BotPauseRules.TAG)
    }

    @Test
    fun researcherTemplateMakesARealReply() = runBlocking {
        val t = BotTemplates.byKey("researcher")
        val bot = Bot(2L, "Researcher", t.job, t.color, model = t.model, denyTools = BotPermissions.encodeDeny(t.denyTools), instructions = t.instructions)
        val memory = MemoryService(InMemoryBackend(), botId = bot.id)
        val dir = java.nio.file.Files.createTempDirectory("p48").toFile()
        val runner = ToolRunner(memory, FileStore(dir, dir))
        var asked = 0
        val client = FakeClient { _, _ -> asked++; "Paris is the capital of France. Source: https://example.com/paris" }
        val system = BotPrompt.single(bot, memory.promptBlock("research"), emptyList())
        assertTrue(system.contains(t.instructions))
        val endpoint = Endpoint("custom", "Test", "http://localhost", "k", "m")
        val out = Agent(client).run(listOf(endpoint), 2, listOf(ChatMessage("user", "What is the capital of France?")), runner, system = system, onStepStart = {}, onStepEnd = { _, _, _ -> })
        assertEquals(1, asked)
        assertTrue(client.lastSystem.contains(t.instructions))
        assertTrue(out.contains("Paris is the capital of France"))
        assertTrue(out.contains("example.com/paris"))
        assertTrue(memory.recentMessages(10).isEmpty())
    }

    @Test
    fun duplicateKeepsSettingsButHasNoChatOrMemory() {
        val source = Bot(
            id = 9L, name = "Scout", job = "Looks ahead", color = "violet", createdAt = 100L, notify = false,
            model = "gemini", denyApps = "calendar,contacts", denyVault = "vault-1", denyTools = "send_sms,gmail_send",
            instructions = "Watch the road and report plainly.", paused = true
        )
        val existing = listOf(Bot(1L, "Rook", "", "blue"), source)
        val copy = BotTemplates.duplicate(source, existing, now = 500L)
        assertEquals("Scout copy", copy.name)
        assertEquals(source.job, copy.job)
        assertEquals(source.instructions, copy.instructions)
        assertEquals(source.color, copy.color)
        assertEquals(source.model, copy.model)
        assertEquals(source.notify, copy.notify)
        assertEquals(source.denyApps, copy.denyApps)
        assertEquals(source.denyVault, copy.denyVault)
        assertEquals(source.denyTools, copy.denyTools)
        assertEquals(0L, copy.id)
        assertFalse(copy.lead)
        assertFalse(copy.paused)
        assertEquals(500L, copy.createdAt)
        // A second copy gets the next clear name.
        assertEquals("Scout copy 2", BotTemplates.uniqueCopyName("Scout", existing + copy))
        // The duplicate record is settings only: no chat, memory, library or run-history fields exist on it.
        val json = BotTemplates.exportJson(copy)
        assertFalse(json.contains("messages"))
        assertFalse(json.contains("facts"))
        assertFalse(json.contains("library"))
        assertFalse(json.contains("runs"))
        assertFalse(json.contains("apiKey"))
    }

    @Test
    fun pausedBotScheduleDoesNotRunAndResumeMakesItRun() = runBlocking {
        val base = FakeRoutineStore()
        val paused = mutableSetOf(1L)
        val store = PauseStore(base, paused)
        val utc = java.util.TimeZone.getTimeZone("UTC")
        val now = 1_700_000_000_000L
        var modelCalls = 0
        val engine = RoutineEngine(store, FakeWork(), clock = { now }, zone = utc, runModel = { modelCalls++; "Scheduled check done." })
        val id = base.addRoutine(Routine(0, "Morning check", "look at the calendar", "MINUTES", everyMinutes = 5, botId = 1L, nextRunAt = now))
        // Paused: due schedule does not start, no model call, no run row, no chat rows.
        var out = engine.execute(id, force = true, now = now) as RoutineEngine.Outcome.Done
        assertFalse(out.ran)
        assertEquals("paused", out.note)
        assertEquals(0, modelCalls)
        assertTrue(base.routineRuns(10).isEmpty())
        assertTrue(base.recentMessagesForBot(1L, 10).isEmpty())
        // Nothing was deleted by pause.
        assertNotNull(base.routine(id))
        // Resume: the same schedule now runs for real.
        paused.remove(1L)
        out = engine.execute(id, force = true, now = now) as RoutineEngine.Outcome.Done
        assertTrue(out.ran)
        assertEquals(1, modelCalls)
        assertEquals("Scheduled check done.", base.routineRuns(10).single().result)
        assertEquals(2, base.recentMessagesForBot(1L, 10).size)
    }

    @Test
    fun exportedThenImportedBotMatchesOriginalAndHasNoSecrets() {
        val original = Bot(
            id = 12L, name = "Planner", job = "Turns goals into short plans", color = "teal", archived = false, createdAt = 1234L,
            notify = false, lead = false, model = "nvidia", denyApps = "calendar,contacts", denyVault = "vault-1,vault-2",
            denyTools = "gmail_send,send_sms,stripe_refund", instructions = "Plan plainly and check each step.", paused = true
        )
        val file = BotTemplates.exportFileName(original.name)
        assertEquals(".rookbot", BotTemplates.EXTENSION)
        assertTrue(file.endsWith(".rookbot"))
        val json = BotTemplates.exportJson(original)
        assertFalse(json.contains("apiKey"))
        assertFalse(json.contains("sk-"))
        assertFalse(json.contains("messages"))
        assertFalse(json.contains("facts"))
        assertFalse(json.contains("chats"))
        assertFalse(json.contains("vaultValues"))
        assertFalse(json.contains("library"))
        assertTrue(json.contains("\"format\": \"rook-bot\""))
        assertTrue(json.contains("\"version\": 1"))
        val line = BotTemplates.exportLine(original.name, file)
        assertTrue(line.startsWith("Exported Planner to Planner.rookbot."))
        assertTrue(line.contains(BotTemplates.NO_SECRETS_LINE))

        val res = BotTemplates.importBot(json, listOf(Bot(1L, "Rook", "", "blue")), now = 9999L)
        val imported = res.bot
        assertNotNull(imported)
        imported!!
        assertTrue(imported.paused)
        assertEquals(original.copy(id = 0L, createdAt = 9999L), imported)
        // Import on a second device where the name already exists gets a clear copy name, same settings.
        val clash = BotTemplates.importBot(json, listOf(Bot(1L, "Rook", "", "blue"), original), now = 9999L)
        assertEquals("Planner copy", clash.bot!!.name)
        assertEquals(original.instructions, clash.bot!!.instructions)
        assertEquals(original.denyTools, clash.bot!!.denyTools)
        // Bad files are refused with a plain line.
        assertNotNull(BotTemplates.importBot("not json", emptyList()).error)
        assertNotNull(BotTemplates.importBot("{\"format\":\"other\"}", emptyList()).error)
        assertNotNull(BotTemplates.importBot("{\"format\":\"rook-bot\",\"version\":9}", emptyList()).error)
    }

    @Test
    fun pauseAndResumeLinesUseSameWords() {
        assertEquals("Paused Scout. Its automations will not start until you resume it.", BotPauseRules.pauseLine("Scout"))
        assertEquals("Resumed Scout. Its automations can start again.", BotPauseRules.resumeLine("Scout"))
        assertEquals("Scout is paused. Nothing started.", BotPauseRules.blockedLine("Scout"))
        assertTrue(BotPauseRules.LINE.contains("schedules") && BotPauseRules.LINE.contains("triggers") && BotPauseRules.LINE.contains("workflows") && BotPauseRules.LINE.contains("lead check-ins"))
    }
}
