package com.corbin.pocketagent

import kotlinx.coroutines.runBlocking
import org.json.JSONArray
import org.json.JSONObject
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Test
import java.io.File
import java.net.InetAddress
import java.net.ServerSocket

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

    /** Minimal local OpenAI-compatible HTTP server using only java.net, so it runs in Android unit tests. */
    private class FakeOpenAi {
        val calls = mutableListOf<String>()
        private val server = ServerSocket(0, 50, InetAddress.getByName("127.0.0.1"))
        val base = "http://127.0.0.1:${server.localPort}/v1"
        private val thread = Thread {
            try {
                while (!server.isClosed) {
                    val socket = try { server.accept() } catch (e: Exception) { break }
                    socket.use { s ->
                        val input = s.getInputStream().buffered()
                        val headers = StringBuilder()
                        while (true) {
                            val b = input.read()
                            if (b < 0) break
                            headers.append(b.toChar())
                            if (headers.endsWith("\r\n\r\n")) break
                        }
                        val head = headers.toString()
                        val len = Regex("(?i)content-length:\\s*(\\d+)").find(head)?.groupValues?.get(1)?.toIntOrNull() ?: 0
                        val buf = ByteArray(len)
                        var off = 0
                        while (off < len) {
                            val n = input.read(buf, off, len - off)
                            if (n < 0) break
                            off += n
                        }
                        val json = JSONObject(String(buf, 0, off, Charsets.UTF_8))
                        val model = json.optString("model")
                        calls.add(model)
                        val messages = json.optJSONArray("messages") ?: JSONArray()
                        var hasToolResult = false
                        for (i in 0 until messages.length()) {
                            val m = messages.optJSONObject(i) ?: continue
                            val c = m.opt("content") as? String ?: continue
                            if (c.startsWith("TOOL RESULT")) hasToolResult = true
                        }
                        val out: String
                        val code: Int
                        if (model == "fail-model") {
                            code = 503
                            out = JSONObject().put("error", JSONObject().put("message", "busy")).toString()
                        } else {
                            val content = when {
                                model == "tool-model" && !hasToolResult ->
                                    JSONObject().put("tool", "remember").put("args", JSONObject().put("text", "bot fact")).toString()
                                model == "tool-model" -> "Tool reply from tool-model"
                                else -> "Reply from $model"
                            }
                            code = 200
                            out = JSONObject().put(
                                "choices", JSONArray().put(JSONObject().put("message", JSONObject().put("content", content)))
                            ).toString()
                        }
                        val bytes = out.toByteArray(Charsets.UTF_8)
                        val reason = if (code == 200) "OK" else "Service Unavailable"
                        val resp = "HTTP/1.1 $code $reason\r\nContent-Type: application/json\r\nContent-Length: ${bytes.size}\r\nConnection: close\r\n\r\n"
                        val os = s.getOutputStream()
                        os.write(resp.toByteArray(Charsets.US_ASCII))
                        os.write(bytes)
                        os.flush()
                    }
                }
            } catch (_: Exception) {
                // Server is closing.
            }
        }.apply { isDaemon = true; start() }

        fun stop() {
            try { server.close() } catch (_: Exception) { }
            thread.interrupt()
        }
    }

    private suspend fun ask(endpoints: List<Endpoint>, tools: ToolRunner, purpose: String, switches: MutableList<String> = mutableListOf(), retryDelayMs: Long = 0L): String {
        return Agent(ModelClient()).run(
            endpoints = endpoints,
            maxSteps = 4,
            history = listOf(ChatMessage("user", "hello")),
            tools = tools,
            system = "sys",
            onStepStart = {},
            onStepEnd = { _, _, _ -> },
            onModelSwitch = { switches.add(it) },
            retryDelayMs = retryDelayMs,
            purpose = purpose
        )
    }

    @Test
    fun localFakeOpenAiServerOwnModelSharedChainAndToolCall() = runBlocking {
        val fake = FakeOpenAi()
        try {
            val base = fake.base
            val sharedEp = Endpoint("nvidia", "Shared Model", base, "k", "shared-model", supportsImages = false)
            val ownEp = Endpoint("custom:1", "Fake Bot Model", base, "k", "fake-model", supportsImages = false)
            val toolEp = Endpoint("custom:3", "Tool Bot Model", base, "k", "tool-model", supportsImages = false)
            val sharedChain = listOf(sharedEp)

            val own = ask(BotModelRules.resolve(listOf(sharedEp, ownEp), "custom:1"), runner(), BotModelRules.purpose("Chat", "Scout", "custom:1"))
            assertEquals("Reply from fake-model", own)

            fake.calls.clear()
            val other = ask(BotModelRules.resolve(sharedChain, ""), runner(), "Chat")
            assertEquals("Reply from shared-model", other)
            assertEquals(listOf("shared-model"), fake.calls)

            // Tool call and the final reply both stay on the bot's own model.
            fake.calls.clear()
            val memory = MemoryService(InMemoryBackend())
            val dir = java.nio.file.Files.createTempDirectory("p45tool").toFile()
            val toolRunner = ToolRunner(memory, FileStore(dir, dir))
            val toolOut = ask(BotModelRules.resolve(listOf(sharedEp, toolEp), "custom:3"), toolRunner, BotModelRules.purpose("Chat", "Writer", "custom:3"))
            assertEquals("Tool reply from tool-model", toolOut)
            assertEquals(listOf("tool-model", "tool-model"), fake.calls)
            assertTrue(memory.facts().any { it.text == "bot fact" })
        } finally {
            fake.stop()
        }
    }

    @Test
    fun failingOverrideRetriesThenFallsBackToSharedChainWithPlainLine() = runBlocking {
        val fake = FakeOpenAi()
        try {
            val base = fake.base
            val sharedEp = Endpoint("nvidia", "Shared Model", base, "k", "shared-model", supportsImages = false)
            val brokenEp = Endpoint("custom:2", "Broken Model", base, "k", "fail-model", supportsImages = false)
            val switches = mutableListOf<String>()
            val out = ask(
                BotModelRules.resolve(listOf(sharedEp, brokenEp), "custom:2"),
                runner(),
                BotModelRules.purpose("Group", "Scout", "custom:2"),
                switches
            )
            assertEquals("Reply from shared-model", out)
            assertEquals(listOf("fail-model", "fail-model", "shared-model"), fake.calls)
            assertEquals(
                listOf("This bot's model Broken Model did not answer (busy right now). Falling back to the shared chain: Shared Model."),
                switches
            )
        } finally {
            fake.stop()
        }
    }
}
