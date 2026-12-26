package com.corbin.pocketagent

import kotlinx.coroutines.runBlocking
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNotNull
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test
import java.io.File
import java.util.Base64

class Piece39Test {
    private class FakeBackend : ProviderBackend {
        val rows = mutableListOf<CustomProvider>()
        private var nextId = 1L
        override fun providerRows(): List<CustomProvider> = rows.toList()
        override fun providerRow(id: Long): CustomProvider? = rows.firstOrNull { it.id == id }
        override fun addProvider(name: String, baseUrl: String, model: String, keyEnc: String, enabled: Boolean, at: Long): Long {
            val id = nextId++
            rows.add(CustomProvider(id, name, baseUrl, model, keyEnc, enabled, at, at))
            return id
        }
        override fun updateProvider(id: Long, name: String, baseUrl: String, model: String, keyEnc: String, enabled: Boolean, updatedAt: Long): Boolean {
            val i = rows.indexOfFirst { it.id == id }
            if (i < 0) return false
            rows[i] = rows[i].copy(name = name, baseUrl = baseUrl, model = model, keyEnc = keyEnc, enabled = enabled, updatedAt = updatedAt)
            return true
        }
        override fun deleteProvider(id: Long): Boolean = rows.removeAll { it.id == id }
    }

    /** Reversible test cipher standing in for the Android Keystore. The real app uses AndroidVaultCipher. */
    private class FakeCipher : VaultCipher {
        override fun encrypt(plain: String): String = "enc:" + Base64.getEncoder().encodeToString(plain.toByteArray())
        override fun decrypt(encoded: String): String =
            String(Base64.getDecoder().decode(encoded.removePrefix("enc:")))
    }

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
    private val builtins = listOf(gemini, nvidia, kitani)

    private fun runner(): ToolRunner {
        val dir = java.nio.file.Files.createTempDirectory("p39").toFile()
        return ToolRunner(MemoryService(InMemoryBackend()), FileStore(dir, dir), web = StubWeb())
    }

    @Test
    fun urlHandlingKeepsTypedBaseAndOnlyAppendsChatCompletions() {
        assertNull(ProviderRules.validateBaseUrl("https://api.example.com/v1"))
        assertNull(ProviderRules.validateBaseUrl("https://api.example.com"))
        assertNull(ProviderRules.validateBaseUrl("https://host.example/openai/v1"))
        assertNotNull(ProviderRules.validateBaseUrl("http://api.example.com/v1"))
        assertNotNull(ProviderRules.validateBaseUrl(""))
        assertNotNull(ProviderRules.validateBaseUrl("api.example.com/v1"))
        assertNotNull(ProviderRules.validateBaseUrl("https://"))
        assertNotNull(ProviderRules.validateBaseUrl("https://host with space/v1"))
        assertNotNull(ProviderRules.validateBaseUrl("https://user:pass@host/v1"))
        assertEquals("https://api.example.com/v1/chat/completions", ProviderRules.chatUrl("https://api.example.com/v1"))
        assertEquals("https://api.example.com/chat/completions", ProviderRules.chatUrl("https://api.example.com"))
        assertEquals("https://host.example/openai/chat/completions", ProviderRules.chatUrl("https://host.example/openai"))
        assertEquals("https://host.example/v1/chat/completions", ProviderRules.chatUrl(" https://host.example/v1/ "))
        // The existing OpenAI client helper uses the exact same URL rule.
        assertEquals(ProviderRules.chatUrl("https://host.example/openai"), Endpoints.chatCompletionsUrl("https://host.example/openai"))
    }

    @Test
    fun keyIsEncryptedAtRestMaskedAndReplaceable() {
        assertEquals("rook_vault_aes_v1", ProviderCrypto.KEY_ALIAS)
        val backend = FakeBackend()
        val store = ProviderStore(backend, FakeCipher())
        val secret = "sk-free-secret-1234567890"
        val id = store.add("My free model", "https://api.example.com/v1", "free-model", secret, 1000L)
        val row = store.provider(id)!!
        assertFalse(row.keyEnc.contains(secret))
        assertFalse(row.keyEnc.contains("sk-free"))
        assertTrue(row.keyEnc.startsWith("enc:"))
        assertEquals(secret, store.keyFor(row))
        assertEquals("••••7890", store.maskedKey(row))
        assertFalse(store.maskedKey(row).contains(secret))
        assertNotNull(ProviderRules.validate("Name", "http://api.example.com/v1", "model", secret, true))
        assertNotNull(ProviderRules.validate("Name", "https://api.example.com/v1", "model", "", true))
        // A blank key on edit keeps the old ciphertext; a new key replaces it.
        assertTrue(store.update(id, "Renamed", "https://api.example.com/v1", "free-model", null, 2000L))
        assertEquals(row.keyEnc, store.provider(id)!!.keyEnc)
        assertTrue(store.update(id, "Renamed", "https://api.example.com/v1", "free-model", "sk-new-key-987654", 3000L))
        assertEquals("sk-new-key-987654", store.keyFor(store.provider(id)!!))
        assertFalse(store.provider(id)!!.keyEnc.contains("sk-new-key-987654"))
        assertEquals("••••7654", store.maskedKey(store.provider(id)!!))
    }

    @Test
    fun chainOrderDefaultsAfterBuiltinsAndSupportsReorderAndDisableDelete() {
        val backend = FakeBackend()
        val store = ProviderStore(backend, FakeCipher())
        val a = store.add("Alpha", "https://a.example/v1", "alpha-model", "sk-aaaa1111", 1L)
        val b = store.add("Beta", "https://b.example/v1", "beta-model", "sk-bbbb2222", 2L)
        val rows = store.providers()
        assertEquals(listOf("builtin:gemini", "builtin:nvidia", "builtin:kitani", "custom:$a", "custom:$b"),
            ProviderOrderRules.effective(emptyList(), builtins, rows))
        // Default order puts custom providers after Gemini, NVIDIA and Kitani.
        val defaultEnds = ProviderOrderRules.orderedEndpoints(builtins, rows, emptyList()) { store.endpoint(it) }
        assertEquals(listOf("Gemini", "NVIDIA", "Kitani", "Alpha", "Beta"), defaultEnds.map { it.displayName })
        // Reorder: move Beta up above Kitani, then above NVIDIA and Gemini.
        var order = ProviderOrderRules.effective(emptyList(), builtins, rows)
        order = ProviderOrderRules.move(order, "custom:$b", -1)
        order = ProviderOrderRules.move(order, "custom:$b", -1)
        order = ProviderOrderRules.move(order, "custom:$b", -1)
        order = ProviderOrderRules.move(order, "custom:$b", -1)
        assertEquals(listOf("custom:$b", "builtin:gemini", "builtin:nvidia", "builtin:kitani", "custom:$a"), order)
        val reordered = ProviderOrderRules.orderedEndpoints(builtins, rows, order) { store.endpoint(it) }
        assertEquals(listOf("Beta", "Gemini", "NVIDIA", "Kitani", "Alpha"), reordered.map { it.displayName })
        // FallbackRules order respects the reordered chain and sends custom first.
        assertEquals(listOf("Beta", "Gemini", "NVIDIA", "Kitani", "Alpha"),
            FallbackRules.order(null, reordered).map { it.displayName })
        // New provider not in saved order is appended after existing providers.
        val c = store.add("Gamma", "https://c.example/v1", "gamma-model", "sk-cccc3333", 3L)
        assertEquals("custom:$c", ProviderOrderRules.effective(order, builtins, store.providers()).last())
        // Disable: stays in the order list, removed from callable endpoints.
        assertTrue(store.setEnabled(b, false, 4L))
        assertFalse(store.provider(b)!!.enabled)
        assertNull(store.endpoint(store.provider(b)!!))
        val afterDisable = ProviderOrderRules.orderedEndpoints(builtins, store.providers(), order) { store.endpoint(it) }
        assertFalse(afterDisable.any { it.displayName == "Beta" })
        assertEquals(listOf("custom:$b", "builtin:gemini", "builtin:nvidia", "builtin:kitani", "custom:$a"),
            ProviderOrderRules.effective(order, builtins, store.providers()).take(5))
        // Enable again restores the same place in the chain.
        assertTrue(store.setEnabled(b, true, 5L))
        assertEquals(listOf("Beta", "Gemini", "NVIDIA", "Kitani", "Alpha"),
            ProviderOrderRules.orderedEndpoints(builtins, store.providers(), order) { store.endpoint(it) }.take(5).map { it.displayName })
        // Delete: gone from rows and chain; remaining order filters it out.
        assertTrue(store.delete(b))
        assertNull(store.provider(b))
        val afterDelete = ProviderOrderRules.orderedEndpoints(builtins, store.providers(), order) { store.endpoint(it) }
        assertEquals(listOf("Gemini", "NVIDIA", "Kitani", "Alpha", "Gamma"), afterDelete.map { it.displayName })
        assertEquals(listOf("builtin:gemini", "builtin:nvidia", "builtin:kitani", "custom:$a", "custom:$c"),
            ProviderOrderRules.effective(order, builtins, store.providers()))
    }

    @Test
    fun customProviderRetriesOnceThenNextAndCoolsDownLikeBuiltins() = runBlocking {
        val backend = FakeBackend()
        val store = ProviderStore(backend, FakeCipher())
        val id = store.add("Free model", "https://free.example/v1", "free-model", "sk-free-9999", 1L)
        val custom = store.endpoint(store.provider(id)!!)!!
        assertEquals("custom:$id", custom.provider)
        assertEquals("https://free.example/v1", custom.baseUrl)
        assertFalse(custom.supportsImages)
        // Cooling order: the custom provider goes last, never removed.
        val cooling = setOf(FallbackRules.key(custom))
        assertEquals(listOf("Gemini", "NVIDIA", "Kitani", "Free model"),
            FallbackRules.order(null, listOf(custom, gemini, nvidia, kitani), cooling).map { it.displayName })
        assertEquals(listOf("Gemini", "NVIDIA", "Kitani", "Free model"),
            FallbackRules.order(null, listOf(gemini, nvidia, kitani, custom), cooling).map { it.displayName })
        // Default custom-last chain: built-ins fail (twice each), then the custom provider answers.
        val client = ScriptedClient { endpoint, _ ->
            if (endpoint.provider == "custom:$id") "Answered by Free model."
            else throw ModelException("${endpoint.displayName} error 429: rate limited")
        }
        val switches = mutableListOf<String>()
        val out = Agent(client).run(
            endpoints = listOf(gemini, nvidia, kitani, custom),
            maxSteps = 3,
            history = listOf(ChatMessage("user", "hello")),
            tools = runner(),
            system = "sys",
            onStepStart = {},
            onStepEnd = { _, _, _ -> },
            onModelSwitch = { switches.add(it) },
            retryDelayMs = 0L
        )
        assertEquals(listOf("gemini", "gemini", "nvidia", "nvidia", "kitani", "kitani", "custom:$id"), client.calls)
        assertEquals(3, switches.size)
        assertEquals("Kitani is busy, trying another model", switches.last())
        assertEquals("Answered by Free model.", out)
        // When the custom provider is first and fails fast, it retries once then switches to Gemini.
        switches.clear()
        val firstClient = ScriptedClient { endpoint, _ ->
            if (endpoint.provider == "custom:$id") throw ModelException("Free model error 503: busy")
            "Answered by Gemini."
        }
        val out2 = Agent(firstClient).run(
            endpoints = listOf(custom, gemini, nvidia, kitani),
            maxSteps = 3,
            history = listOf(ChatMessage("user", "hello")),
            tools = runner(),
            system = "sys",
            onStepStart = {},
            onStepEnd = { _, _, _ -> },
            onModelSwitch = { switches.add(it) },
            retryDelayMs = 0L
        )
        assertEquals(listOf("custom:$id", "custom:$id", "gemini"), firstClient.calls)
        assertEquals(listOf("Free model is busy, trying another model"), switches)
        assertEquals("Answered by Gemini.", out2)
        // Health rules apply to the custom provider: two failures cause a 5 minute cooldown.
        val now = 1_800_000_000_000L
        var h = ProviderHealth()
        h = ProviderHealthRules.afterFailure(h, now, "Free model error 429: rate limited")
        assertEquals(0L, h.cooldownUntil)
        h = ProviderHealthRules.afterFailure(h, now + 1000, "Free model error 429: rate limited")
        assertEquals(now + 1000 + ProviderHealthRules.COOLDOWN_MS, h.cooldownUntil)
        assertEquals(HealthStatus.OUT_OF_QUOTA, ProviderHealthRules.status(h, now + 2000))
        assertEquals("busy or rate limited", ProviderHealthRules.outcome(false, "Free model error 429: rate limited"))
        assertEquals("answered", ProviderHealthRules.outcome(true, null))
    }

    @Test
    fun abliteratedNeverUsesCustomProviders() = runBlocking {
        val backend = FakeBackend()
        val store = ProviderStore(backend, FakeCipher())
        val id = store.add("Free model", "https://free.example/v1", "free-model", "sk-free-9999", 1L)
        val rows = store.providers()
        val custom = store.endpoint(rows.first())!!
        // Pure decision: Abliterated returns built-ins only, even when a custom provider exists.
        assertEquals(listOf("Gemini", "NVIDIA", "Kitani"),
            CustomProviders.withCustom(true, builtins, rows, emptyList()) { store.endpoint(it) }.map { it.displayName })
        assertTrue(CustomProviders.withCustom(true, emptyList(), rows, listOf("custom:$id")) { store.endpoint(it) }.isEmpty())
        // Normal mode does include it.
        assertEquals(listOf("Gemini", "NVIDIA", "Kitani", "Free model"),
            CustomProviders.withCustom(false, builtins, rows, emptyList()) { store.endpoint(it) }.map { it.displayName })
        // Abliterated agent with only its own endpoint never calls the custom provider.
        val abliterated = Endpoint("kitani", "Kitani", "https://api.kitani.ai/v1", "k", "abliterated-model")
        val client = ScriptedClient { endpoint, _ ->
            if (endpoint.provider != "kitani") throw AssertionError("Abliterated called ${endpoint.provider}")
            "Abliterated answer."
        }
        val out = Agent(client).run(
            endpoints = listOf(abliterated),
            maxSteps = 3,
            history = listOf(ChatMessage("user", "hello")),
            tools = runner(),
            system = "sys",
            onStepStart = {},
            onStepEnd = { _, _, _ -> },
            retryDelayMs = 0L,
            tracking = ModelTracking.ABLITERATED
        )
        assertEquals(listOf("kitani"), client.calls)
        assertEquals("Abliterated answer.", out)
        assertFalse(client.calls.contains("custom:$id"))
        assertFalse(ModelHealth.tracksUsage(ModelTracking.ABLITERATED))
    }
}
