package com.corbin.pocketagent

import kotlinx.coroutines.delay
import kotlinx.coroutines.runBlocking
import org.json.JSONObject
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Test
import java.io.File

class Piece38Test {
    private class ScriptedClient(private val onAsk: suspend (Endpoint, List<ChatMessage>) -> String) : ModelClient() {
        val calls = mutableListOf<String>()
        override suspend fun chat(endpoint: Endpoint, system: String, messages: List<ChatMessage>): String {
            calls.add(endpoint.provider)
            return onAsk(endpoint, messages)
        }
    }

    private class StubWeb : WebOps {
        override suspend fun open(url: String) = PageInfo(url, "Example", "Example page text", null)
        override suspend fun readPage() = "URL: https://example.com\nText: Example page text"
        override suspend fun click(target: String) = "Clicked"
        override suspend fun typeInto(field: String, text: String) = "Typed"
        override suspend fun scroll(direction: String) = "Scrolled $direction"
        override suspend fun waitFor(ms: Long?, text: String?) = "Waited"
        override suspend fun goBack() = "Back"
        override suspend fun describe() = "Page"
        override suspend fun uploadFile(field: String, file: File) = "Uploaded"
    }

    private fun ep(provider: String, name: String) = Endpoint(provider, name, "http://localhost", "k", "m")
    private val gemini = ep("gemini", "Gemini")
    private val nvidia = ep("nvidia", "NVIDIA")
    private val kitani = ep("kitani", "Kitani")
    private val abliterated = Endpoint("kitani", "Kitani", "http://localhost", "k", "qwen-abliterated")

    private fun tool(name: String, args: String = "{}") = "{\"tool\":\"$name\",\"args\":$args}"

    private fun runner(): ToolRunner {
        val dir = java.nio.file.Files.createTempDirectory("p38").toFile()
        return ToolRunner(MemoryService(InMemoryBackend()), FileStore(dir, dir), web = StubWeb())
    }

    @Test
    fun retryOrderSingleRetryThenNextProviderFinishesTurn() = runBlocking {
        val client = ScriptedClient { endpoint, _ ->
            if (endpoint.provider == "gemini") throw ModelException("Gemini error 429: You exceeded your current quota")
            "Answered by the next model."
        }
        val switches = mutableListOf<String>()
        val out = Agent(client).run(
            endpoints = listOf(gemini, nvidia, kitani),
            maxSteps = 3,
            history = listOf(ChatMessage("user", "hello")),
            tools = runner(),
            system = "sys",
            onStepStart = {},
            onStepEnd = { _, _, _ -> },
            onModelSwitch = { switches.add(it) },
            retryDelayMs = 0L
        )
        assertEquals(listOf("gemini", "gemini", "nvidia"), client.calls)
        assertEquals(listOf("Gemini is busy, trying another model"), switches)
        assertEquals("Answered by the next model.", out)
        assertFalse(out.contains("429"))
        assertFalse(out.contains("quota"))
    }

    @Test
    fun turnFailsOnlyWhenAllProvidersFailWithOnePlainLine() = runBlocking {
        val client = ScriptedClient { _, _ -> throw ModelException("NVIDIA error 503: Service Unavailable {\"status\":503}") }
        val switches = mutableListOf<String>()
        val out = Agent(client).run(
            endpoints = listOf(gemini, nvidia, kitani),
            maxSteps = 3,
            history = listOf(ChatMessage("user", "hello")),
            tools = runner(),
            system = "sys",
            onStepStart = {},
            onStepEnd = { _, _, _ -> },
            onModelSwitch = { switches.add(it) },
            retryDelayMs = 0L
        )
        // Exactly one retry per provider, then the next provider. No loop.
        assertEquals(listOf("gemini", "gemini", "nvidia", "nvidia", "kitani", "kitani"), client.calls)
        assertEquals(2, switches.size)
        assertTrue(out.startsWith("No model could answer right now."))
        assertTrue(out.endsWith("Wait a minute and try again."))
        assertFalse(out.contains("\n"))
        assertFalse(out.contains("503"))
        assertFalse(out.contains("{"))
        assertFalse(out.contains("Model call failed"))
    }

    @Test
    fun cooldownGoesLastAndIsNeverRemoved() {
        val all = listOf(kitani, nvidia, gemini)
        val cooling = setOf(FallbackRules.key(gemini), FallbackRules.key(nvidia))
        assertEquals(listOf("Kitani", "Gemini", "NVIDIA"), FallbackRules.order(null, all, cooling).map { it.displayName })
        assertEquals(listOf("NVIDIA", "Kitani", "Gemini"), FallbackRules.order(null, all, setOf(FallbackRules.key(gemini))).map { it.displayName })
        assertEquals(listOf("Gemini", "NVIDIA", "Kitani"), FallbackRules.order(null, all, all.map { FallbackRules.key(it) }.toSet()).map { it.displayName })
        // A chosen provider that is cooling goes to the back; a healthy chosen provider stays first.
        assertEquals(listOf("Gemini", "Kitani", "NVIDIA"), FallbackRules.order(nvidia, all, setOf(FallbackRules.key(nvidia))).map { it.displayName })
        assertEquals(listOf("NVIDIA", "Gemini", "Kitani"), FallbackRules.order(nvidia, all).map { it.displayName })
    }

    @Test
    fun healthRecordCooldownAndStatusRules() {
        val now = 1_800_000_000_000L
        var h = ProviderHealth()
        assertEquals(HealthStatus.NOT_CHECKED, ProviderHealthRules.status(h, now))
        h = ProviderHealthRules.afterFailure(h, now, "Gemini error 429: quota")
        assertEquals(0L, h.cooldownUntil)
        assertEquals(HealthStatus.OUT_OF_QUOTA, ProviderHealthRules.status(h, now))
        h = ProviderHealthRules.afterFailure(h, now + 1000, "Gemini error 429: quota")
        assertEquals(2, h.failStreak)
        assertEquals(now + 1000 + ProviderHealthRules.COOLDOWN_MS, h.cooldownUntil)
        assertTrue(h.cooldownUntil > now + 1000)
        assertEquals(2, ProviderHealthRules.failsToday(h, now + 2000))
        assertEquals(0, ProviderHealthRules.failsToday(h, now + 2 * 24 * 60 * 60_000L))
        h = ProviderHealthRules.afterSuccess(h, now + 3000, 1200L)
        assertEquals(0, h.failStreak)
        assertEquals(0L, h.cooldownUntil)
        assertEquals(HealthStatus.WORKING, ProviderHealthRules.status(h, now + 4000))
        assertEquals(1200L, ProviderHealthRules.avgLatencyMs(h))
        // A busy (not quota) failure becomes Busy, not Out of quota.
        val busy = ProviderHealthRules.afterFailure(ProviderHealth(), now, "NVIDIA error 503: busy")
        assertEquals(HealthStatus.BUSY, ProviderHealthRules.status(busy, now))
        assertTrue(ProviderHealthRules.testErrorLine("Gemini error 429: quota").contains("out of quota"))
        assertFalse(ProviderHealthRules.testErrorLine("Gemini error 429: quota").contains("429"))
    }

    @Test
    fun failedProviderRememberedForToolStepsAndFinalFallbackStillWorks() = runBlocking {
        val client = ScriptedClient { endpoint, messages ->
            val last = messages.lastOrNull()?.content.orEmpty()
            val stepBudget = messages.any { it.content.startsWith("STEP BUDGET REACHED") }
            when (endpoint.provider) {
                "gemini" -> throw ModelException("Gemini error 503: Service Unavailable")
                "nvidia" -> when {
                    stepBudget -> throw ModelException("NVIDIA error 503: Service Unavailable")
                    last.startsWith("TOOL RESULT") -> tool("read_page")
                    else -> tool("open_url", "{\"url\":\"https://example.com\"}")
                }
                else -> "Final answer from Kitani."
            }
        }
        val switches = mutableListOf<String>()
        val out = Agent(client).run(
            endpoints = listOf(gemini, nvidia, kitani),
            maxSteps = 1,
            history = listOf(ChatMessage("user", "Open the page")),
            tools = runner(),
            system = "sys",
            onStepStart = {},
            onStepEnd = { _, _, _ -> },
            onModelSwitch = { switches.add(it) },
            retryDelayMs = 0L
        )
        assertEquals(2, client.calls.count { it == "gemini" }) // not retried in a loop on later steps
        assertEquals("Final answer from Kitani.", out)
        assertTrue(switches.contains("Gemini is busy, trying another model"))
        assertTrue(switches.contains("NVIDIA is busy, trying another model"))
        assertTrue(client.calls.contains("kitani"))
        assertFalse(out.contains("503"))
    }

    @Test
    fun slowProviderTimesOutAndNextProviderStarts() = runBlocking {
        val client = ScriptedClient { endpoint, _ ->
            if (endpoint.provider == "gemini") {
                delay(400)
                "Too slow"
            } else {
                "Fast answer from NVIDIA."
            }
        }
        val switches = mutableListOf<String>()
        val out = Agent(client).run(
            endpoints = listOf(gemini, nvidia, kitani),
            maxSteps = 3,
            history = listOf(ChatMessage("user", "hello")),
            tools = runner(),
            system = "sys",
            onStepStart = {},
            onStepEnd = { _, _, _ -> },
            onModelSwitch = { switches.add(it) },
            retryDelayMs = 0L,
            callTimeoutMs = 60L
        )
        // A timeout uses the provider's whole time budget, so the next provider starts instead of a second long wait.
        assertEquals(listOf("gemini", "nvidia"), client.calls)
        assertEquals(listOf("Gemini is busy, trying another model"), switches)
        assertEquals("Fast answer from NVIDIA.", out)
    }

    @Test
    fun abliteratedStaysOnItsOwnEndpointAndHasItsOwnCooldownRecord() = runBlocking {
        val client = ScriptedClient { _, _ -> throw ModelException("Kitani error 429: rate limited") }
        val switches = mutableListOf<String>()
        val out = Agent(client).run(
            endpoints = listOf(abliterated),
            maxSteps = 3,
            history = listOf(ChatMessage("user", "hello")),
            tools = runner(),
            system = "sys",
            onStepStart = {},
            onStepEnd = { _, _, _ -> },
            onModelSwitch = { switches.add(it) },
            retryDelayMs = 0L,
            tracking = ModelTracking.ABLITERATED
        )
        assertEquals(listOf("kitani", "kitani"), client.calls)
        assertFalse(client.calls.contains("gemini"))
        assertFalse(client.calls.contains("nvidia"))
        assertTrue(switches.isEmpty())
        assertTrue(out.startsWith("No model could answer right now."))
        assertTrue(FallbackRules.order(null, listOf(abliterated)).map { it.provider } == listOf("kitani"))
        assertTrue(ModelHealth.tracksUsage(ModelTracking.NORMAL))
        assertFalse(ModelHealth.tracksUsage(ModelTracking.ABLITERATED))
        assertTrue(ModelHealth.prefsName(ModelTracking.NORMAL) != ModelHealth.prefsName(ModelTracking.ABLITERATED))
    }
}
