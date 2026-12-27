package com.corbin.pocketagent

import kotlinx.coroutines.runBlocking
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Test

class Piece45Test {
    private fun endpoint(provider: String, name: String, model: String) =
        Endpoint(provider, name, "https://example.test/v1", "k", model, supportsImages = false)

    private val shared = listOf(
        endpoint("gemini", "Gemini", "gemini-3.5-flash-lite"),
        endpoint("nvidia", "NVIDIA", "qwen/qwen4-35b-a3b"),
        endpoint("kitani", "Kitani", "qwen/qwen4-35b-a3b-abliterated"),
        endpoint("custom:7", "My Server", "my-model")
    )

    private fun runner(): ToolRunner {
        val dir = java.nio.file.Files.createTempDirectory("p45").toFile()
        return ToolRunner(MemoryService(InMemoryBackend()), FileStore(dir, dir))
    }

    @Test
    fun ownModelFirstThenSharedChainAndCleanFallback() {
        assertEquals(listOf("gemini", "nvidia", "kitani", "custom:7"), BotModelRules.resolve(shared, "").map { it.provider })
        assertFalse(BotModelRules.hasOverride(BotModelRules.resolve(shared, "")))
        val own = BotModelRules.resolve(shared, "custom:7")
        assertEquals(listOf("custom:7", "gemini", "nvidia", "kitani"), own.map { it.provider })
        assertTrue(own.first().botOverride)
        assertEquals("My Server", own.first().displayName)
        assertEquals("my-model", own.first().model)
        val builtin = BotModelRules.resolve(shared, "NVIDIA")
        assertEquals(listOf("nvidia", "gemini", "kitani", "custom:7"), builtin.map { it.provider })
        assertTrue(builtin.first().botOverride)
        // Missing or disabled provider, blank choice and Abliterated all stay on the shared chain.
        assertEquals(shared, BotModelRules.resolve(shared, "custom:99"))
        assertEquals(shared, BotModelRules.resolve(shared, "custom:7", abliterated = true))
        assertFalse(BotModelRules.available(shared, "custom:99"))
        assertEquals("My Server (my-model)", BotModelRules.label("custom:7", shared))
        assertEquals("Shared chain", BotModelRules.label("custom:99", shared))
        assertEquals("Models: off", BotModelRules.label("custom:7", shared, abliterated = true))
        assertEquals("My Server — my-model", BotModelRules.optionLabel(own.first()))
        assertEquals("Use the shared chain", BotModelRules.SHARED_LABEL)
        assertEquals("Saved model is not available on this device. Using the shared chain.", BotModelRules.MISSING_LINE)
        assertEquals("Models: off", BotModelRules.ABLITERATED_LINE)
    }

    @Test
    fun modelsUsageShowsBotsAndMissingProviderGoesToShared() {
        val bots = listOf(
            Bot(1, "Rook", "", "blue", lead = true),
            Bot(2, "Scout", "Research", "green", model = "custom:7"),
            Bot(3, "Writer", "Text", "amber", model = "nvidia"),
            Bot(4, "Ghost", "Old model", "violet", model = "custom:99"),
            Bot(5, "Old", "Archived", "red", archived = true, model = "custom:7")
        )
        val lines = BotModelRules.usageLines(bots, shared)
        assertTrue(lines.contains("Shared chain: Rook, Ghost"))
        assertTrue(lines.contains("NVIDIA — qwen/qwen4-35b-a3b: Writer"))
        assertTrue(lines.contains("My Server — my-model: Scout"))
        assertTrue(lines.contains("Saved model not available (using shared chain): Ghost"))
        assertEquals(listOf("Scout"), BotModelRules.botsUsing(bots, shared.last()))
        assertTrue(BotModelRules.usage(bots, shared, abliterated = true).shared.isEmpty())
    }

    @Test
    fun fallbackWordingAndPurposeMatchDesktop() {
        val line = BotModelRules.fallbackLine("My Server", "My Server error 503: busy", "Gemini")
        assertEquals("This bot's model My Server did not answer (busy right now). Falling back to the shared chain: Gemini.", line)
        assertEquals("Group · Scout", BotModelRules.purpose("Group", "Scout", "custom:7"))
        assertEquals("Group", BotModelRules.purpose("Group", "Scout", ""))
        assertEquals("", Bot(2, "Scout", "", "green").model)
        assertEquals("custom:7", Bot(2, "Scout", "", "green", model = "custom:7").model)
        assertEquals("", SyncBotRow(1, "Rook", "", "blue", false, 0L).model)
    }

    /** Same scripted outcomes as desktop/test/bot-model.test.js's local fake OpenAI-compatible server. */
    private class ScriptedModelClient : ModelClient() {
        val calls = mutableListOf<String>()
        override suspend fun chat(endpoint: Endpoint, system: String, messages: List<ChatMessage>): String {
            calls.add(endpoint.model)
            if (endpoint.model == "fail-model") throw ModelException("Broken Model error 503: busy")
            val hasToolResult = messages.any { it.role == "user" && it.content.startsWith("TOOL RESULT") }
            if (endpoint.model == "tool-model") {
                return if (hasToolResult) "Tool reply from tool-model"
                else "{\"tool\":\"remember\",\"args\":{\"text\":\"bot fact\"}}"
            }
            return "Reply from ${endpoint.model}"
        }
    }

    private suspend fun ask(
        client: ModelClient,
        endpoints: List<Endpoint>,
        tools: ToolRunner,
        purpose: String,
        switches: MutableList<String> = mutableListOf()
    ): String {
        return Agent(client).run(
            endpoints = endpoints,
            maxSteps = 4,
            history = listOf(ChatMessage("user", "hello")),
            tools = tools,
            system = "sys",
            onStepStart = {},
            onStepEnd = { _, _, _ -> },
            onModelSwitch = { switches.add(it) },
            retryDelayMs = 0L,
            purpose = purpose
        )
    }

    @Test
    fun ownModelSharedChainAndToolCallRouteLikeDesktopFakeServer() = runBlocking {
        val sharedEp = endpoint("nvidia", "Shared Model", "shared-model")
        val ownEp = endpoint("custom:1", "Fake Bot Model", "fake-model")
        val toolEp = endpoint("custom:3", "Tool Bot Model", "tool-model")
        val sharedChain = listOf(sharedEp)

        val ownClient = ScriptedModelClient()
        val own = ask(
            ownClient,
            BotModelRules.resolve(listOf(sharedEp, ownEp), "custom:1"),
            runner(),
            BotModelRules.purpose("Chat", "Scout", "custom:1")
        )
        assertEquals("Reply from fake-model", own)
        assertEquals(listOf("fake-model"), ownClient.calls)

        val sharedClient = ScriptedModelClient()
        val other = ask(sharedClient, BotModelRules.resolve(sharedChain, ""), runner(), "Chat")
        assertEquals("Reply from shared-model", other)
        assertEquals(listOf("shared-model"), sharedClient.calls)

        // Tool call and the final reply both stay on the bot's own model.
        val toolClient = ScriptedModelClient()
        val memory = MemoryService(InMemoryBackend())
        val dir = java.nio.file.Files.createTempDirectory("p45tool").toFile()
        val toolRunner = ToolRunner(memory, FileStore(dir, dir))
        val toolOut = ask(
            toolClient,
            BotModelRules.resolve(listOf(sharedEp, toolEp), "custom:3"),
            toolRunner,
            BotModelRules.purpose("Chat", "Writer", "custom:3")
        )
        assertEquals("Tool reply from tool-model", toolOut)
        assertEquals(listOf("tool-model", "tool-model"), toolClient.calls)
        assertTrue(memory.facts().any { it.text == "bot fact" })
    }

    @Test
    fun failingOverrideRetriesThenFallsBackToSharedChainWithPlainLine() = runBlocking {
        val sharedEp = endpoint("nvidia", "Shared Model", "shared-model")
        val brokenEp = endpoint("custom:2", "Broken Model", "fail-model")
        val client = ScriptedModelClient()
        val switches = mutableListOf<String>()
        val out = ask(
            client,
            BotModelRules.resolve(listOf(sharedEp, brokenEp), "custom:2"),
            runner(),
            BotModelRules.purpose("Group", "Scout", "custom:2"),
            switches
        )
        assertEquals("Reply from shared-model", out)
        assertEquals(listOf("fail-model", "fail-model", "shared-model"), client.calls)
        assertEquals(
            listOf("This bot's model Broken Model did not answer (busy right now). Falling back to the shared chain: Shared Model."),
            switches
        )
    }
}
