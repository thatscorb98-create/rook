package com.corbin.pocketagent

import kotlinx.coroutines.runBlocking
import org.json.JSONObject
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Test
import java.io.File

/** Piece 80: per-bot model and provider allowlist, enforced before every model call. */
class Piece80Test {
    private fun ep(provider: String, name: String, model: String) =
        Endpoint(provider, name, "https://example.test/v1", "k", model, supportsImages = false)

    private val gemini = ep("gemini", "Gemini", "gemini-fast")
    private val nvidia = ep("nvidia", "NVIDIA", "nvidia-fast")
    private val kitani = ep("kitani", "Kitani", "kitani-free")
    private val shared = listOf(gemini, nvidia, kitani)

    private fun bot(name: String = "Two", model: String = "", models: String = "", providers: String = "") =
        Bot(2, name, "Helper", "teal", model = model, allowedModels = models, allowedProviders = providers)

    private class RecordingClient : ModelClient() {
        val calls = mutableListOf<String>()
        override suspend fun chat(endpoint: Endpoint, system: String, messages: List<ChatMessage>): String {
            calls.add("${endpoint.provider}:${endpoint.model}")
            return "Reply from ${endpoint.displayName}"
        }
    }

    private suspend fun run(client: ModelClient, endpoints: List<Endpoint>): String =
        Agent(client).run(
            endpoints = endpoints,
            maxSteps = 2,
            history = listOf(ChatMessage("user", "hello")),
            tools = ToolRunner(MemoryService(InMemoryBackend()), FileStore(File(System.getProperty("java.io.tmpdir") ?: "."), File(System.getProperty("java.io.tmpdir") ?: "."))),
            system = "sys",
            onStepStart = {},
            onStepEnd = { _, _, _ -> },
            retryDelayMs = 0L,
            purpose = "Test"
        )

    @Test
    fun emptyListFallsBackToGlobalListPlainly() {
        val res = BotModelAllowlist.resolve(shared, bot())
        assertEquals(listOf("gemini", "nvidia", "kitani"), res.endpoints.map { it.provider })
        assertTrue(res.globalFallback)
        assertFalse(res.usedFallback)
        assertEquals("", res.stopped)
        assertEquals("", res.line)
        assertTrue(BotModelAllowlist.GLOBAL_LINE.contains("global model list"))
        val source = File("src/main/java/com/corbin/pocketagent/OptionsActivity.kt").readText()
        assertTrue(source.contains("BotModelAllowlist.GLOBAL_LINE"))
        assertTrue(source.contains("BotModelAllowlist.TITLE"))
        assertTrue(source.contains("Select all"))
        assertTrue(source.contains("allow_model_"))
    }

    @Test
    fun blockedModelIsNeverCalledAndFallbackPicksFirstAllowed() = runBlocking {
        // Chosen model nvidia is blocked; only gemini is allowed. The example line names the fast one.
        val b = bot(model = "nvidia", models = "gemini")
        val res = BotModelAllowlist.resolve(shared, b)
        assertEquals(listOf("gemini"), res.endpoints.map { it.provider })
        assertTrue(res.usedFallback)
        assertEquals("gemini", res.firstAllowed?.provider)
        assertEquals("Two is not allowed to use that model, so I used the fast one.", res.line)
        assertTrue(res.blocked.any { it.provider == "nvidia" })
        val client = RecordingClient()
        run(client, res.endpoints)
        assertEquals(listOf("gemini:gemini-fast"), client.calls)
        assertFalse("blocked nvidia model must never be sent", client.calls.any { it.startsWith("nvidia:") })

        // First allowed in the list wins, not the last or a random one.
        val b2 = bot(model = "gemini", models = "nvidia,kitani")
        val res2 = BotModelAllowlist.resolve(shared, b2)
        assertEquals(listOf("nvidia", "kitani"), res2.endpoints.map { it.provider })
        assertEquals("nvidia", res2.firstAllowed?.provider)
        assertTrue(res2.line.contains("not allowed to use that model"))
        val client2 = RecordingClient()
        run(client2, res2.endpoints)
        assertEquals(listOf("nvidia:nvidia-fast"), client2.calls)
    }

    @Test
    fun nothingAllowedStopsWithPlainMessageAndNoCall() {
        val none = BotModelAllowlist.resolve(shared, bot(models = BotModelAllowlist.NONE))
        assertTrue(none.endpoints.isEmpty())
        assertTrue(none.stopped.contains("no allowed models"))
        assertTrue(none.stopped.contains("no model was called"))
        assertEquals(none.stopped, BotModelAllowlist.unattendedResult(none, "partial answer"))
        val noProviders = BotModelAllowlist.resolve(shared, bot(providers = BotModelAllowlist.NONE))
        assertTrue(noProviders.endpoints.isEmpty())
        assertTrue(noProviders.stopped.contains("no allowed providers"))
        assertEquals(noProviders.stopped, BotModelAllowlist.unattendedResult(noProviders, "partial answer"))
        val client = RecordingClient()
        runBlocking { run(client, none.endpoints + noProviders.endpoints) }
        assertTrue("no model may be called when nothing is allowed", client.calls.isEmpty())
        val source = File("src/main/java/com/corbin/pocketagent/OptionsActivity.kt").readText()
        assertTrue(source.contains("BotModelAllowlist.NO_MODELS_WARNING"))
        assertTrue(source.contains("BotModelAllowlist.NO_PROVIDERS_WARNING"))
        assertTrue(source.contains("allow_models_none"))
    }

    @Test
    fun providerRestrictionIsEnforcedAndCannotBeBypassed() = runBlocking {
        val b = bot(model = "gemini", models = "gemini,nvidia", providers = "nvidia")
        val res = BotModelAllowlist.resolve(shared, b)
        assertEquals(listOf("nvidia"), res.endpoints.map { it.provider })
        assertTrue(res.usedFallback)
        assertEquals("Two is not allowed to use that provider, so I used the NVIDIA one.", res.line)
        val client = RecordingClient()
        run(client, res.endpoints)
        assertEquals(listOf("nvidia:nvidia-fast"), client.calls)
        assertFalse(client.calls.any { it.startsWith("gemini:") })
        // Provider restriction and model restriction layer: allowed model on a blocked provider still does not run.
        val both = bot(models = "gemini", providers = "nvidia")
        val res2 = BotModelAllowlist.resolve(shared, both)
        assertTrue(res2.endpoints.isEmpty())
        assertTrue(res2.stopped.contains("no allowed model for this run"))
        val source = File("src/main/java/com/corbin/pocketagent/OptionsActivity.kt").readText()
        assertTrue(source.contains("BotModelAllowlist.PROVIDER_TITLE"))
        assertTrue(source.contains("allow_provider_"))
    }

    @Test
    fun peerHelperStaysInsideItsOwnListAndNeverUsesSharedHelper() = runBlocking {
        // The helper bot is asked for nvidia but only its own allowlist (gemini) may run.
        val helper = bot(name = "Helper", model = "nvidia", models = "gemini")
        val res = BotModelAllowlist.resolve(shared, helper)
        assertEquals(listOf("gemini"), res.endpoints.map { it.provider })
        assertTrue(res.usedFallback)
        val client = RecordingClient()
        run(client, res.endpoints)
        assertEquals(listOf("gemini:gemini-fast"), client.calls)
        assertFalse(client.calls.any { it.startsWith("nvidia:") })

        // A helper with no allowed model says it cannot, and no shared fallback is swapped in.
        val blockedHelper = bot(name = "Helper", model = "nvidia", models = BotModelAllowlist.NONE)
        val none = BotModelAllowlist.resolve(shared, blockedHelper)
        assertTrue(none.endpoints.isEmpty())
        assertTrue(none.stopped.contains("no allowed models"))
        val client2 = RecordingClient()
        run(client2, none.endpoints)
        assertTrue(client2.calls.isEmpty())
        // Every peer/delegated/helper call site resolves through the allowlist.
        val main = File("src/main/java/com/corbin/pocketagent/MainActivity.kt").readText()
        val screens = File("src/main/java/com/corbin/pocketagent/BotScreens.kt").readText()
        val team = File("src/main/java/com/corbin/pocketagent/TeamChatActivity.kt").readText()
        assertTrue(main.contains("BotModelAllowlist.resolve(Endpoints.forAttachments(baseEndpoints, false), target, false)"))
        assertTrue(main.contains("BotModelAllowlist.resolveOrdered(endpoints, activeBot)"))
        assertTrue(screens.contains("BotModelAllowlist.resolve(endpoints, bot, false)"))
        assertTrue(team.contains("BotModelAllowlist.resolve(endpoints, ov, false)"))
    }

    @Test
    fun scheduledAndTriggerRunsRecordBlockInResult() {
        val scheduledBot = bot(name = "Two", model = "gemini", models = "nvidia")
        val sched = BotModelAllowlist.resolve(shared, scheduledBot)
        val schedResult = BotModelAllowlist.unattendedResult(sched, "Found 3 shops.")
        assertTrue(schedResult.startsWith("Two is not allowed to use that model, so I used the NVIDIA one."))
        assertTrue(schedResult.contains("Found 3 shops."))
        val triggerBot = bot(name = "Two", model = "gemini", models = "gemini,nvidia", providers = "nvidia")
        val trig = BotModelAllowlist.resolve(shared, triggerBot)
        val trigResult = BotModelAllowlist.unattendedResult(trig, "New issue found.")
        assertTrue(trigResult.contains("not allowed to use that provider"))
        assertTrue(trigResult.contains("New issue found."))
        val stopped = BotModelAllowlist.resolve(shared, bot(models = BotModelAllowlist.NONE))
        assertEquals(stopped.stopped, BotModelAllowlist.unattendedResult(stopped, "This partial work must not be claimed."))
        val jobs = File("src/main/java/com/corbin/pocketagent/Jobs.kt").readText()
        val triggers = File("src/main/java/com/corbin/pocketagent/TriggerRunner.kt").readText()
        assertTrue(jobs.contains("BotModelAllowlist.unattendedResult(policy, raw)"))
        assertTrue(triggers.contains("BotModelAllowlist.unattendedResult(policy, text)"))
        assertTrue(triggers.contains("if (policy.stopped.isNotBlank()) return@withContext policy.stopped"))
    }

    @Test
    fun abliteratedWinsOverAnyBotAllowlist() {
        val ab = ep("kitani", "Kitani", "abliterated-free")
        val res = BotModelAllowlist.resolve(shared, bot(models = BotModelAllowlist.NONE, providers = BotModelAllowlist.NONE), abliterated = true, abliteratedEndpoint = ab)
        assertEquals(listOf(ab), res.endpoints)
        assertEquals("", res.stopped)
        assertTrue(res.globalFallback)
        // Even a narrow normal allowlist cannot open a normal model in Abliterated.
        val normalOnly = bot(models = "gemini")
        val res2 = BotModelAllowlist.resolve(shared, normalOnly, abliterated = true, abliteratedEndpoint = ab)
        assertEquals(listOf(ab), res2.endpoints)
        val main = File("src/main/java/com/corbin/pocketagent/MainActivity.kt").readText()
        assertTrue(main.contains("activeMode != Mode.ABLITERATED"))
        val options = File("src/main/java/com/corbin/pocketagent/OptionsActivity.kt").readText()
        assertTrue(options.contains("BotModelAllowlist.ABLITERATED_LINE"))
    }

    @Test
    fun syncNewestWinsAndOldRecordsKeepLocalAllowlists() {
        val old = SyncRecord("bot-2", 100, false, JSONObject().put("name", "Two").put("allowedModels", "gemini").put("allowedProviders", ""))
        val newer = SyncRecord("bot-2", 200, false, JSONObject().put("name", "Two").put("allowedModels", "nvidia,kitani").put("allowedProviders", "nvidia"))
        val merged = SyncMerge.merge(listOf(old), listOf(newer))
        assertEquals(1, merged.size)
        assertEquals("nvidia,kitani", merged[0].data.optString("allowedModels"))
        assertEquals("nvidia", merged[0].data.optString("allowedProviders"))
        val reverse = SyncMerge.merge(listOf(newer), listOf(old))
        assertEquals("nvidia,kitani", reverse[0].data.optString("allowedModels"))
        val sync = File("src/main/java/com/corbin/pocketagent/Sync.kt").readText()
        assertTrue(sync.contains("put(\"allowedModels\", r.allowedModels)"))
        assertTrue(sync.contains("put(\"allowedProviders\", r.allowedProviders)"))
        assertTrue(sync.contains("val allowedModels = if (d.has(\"allowedModels\")) d.optString(\"allowedModels\", \"\") else null"))
        assertTrue(sync.contains("val allowedProviders = if (d.has(\"allowedProviders\")) d.optString(\"allowedProviders\", \"\") else null"))
        val row = SyncBotRow(2, "Two", "Helper", "teal", false, 5L)
        assertEquals("", row.allowedModels)
        assertEquals("", row.allowedProviders)
    }

    @Test
    fun migrationGivesExistingBotsEmptyListAndHeaderShowsLastModel() {
        val oldBot = Bot(2, "Two", "Helper", "teal")
        assertEquals("", oldBot.allowedModels)
        assertEquals("", oldBot.allowedProviders)
        val res = BotModelAllowlist.resolve(shared, oldBot)
        assertEquals(shared, res.endpoints)
        val db = File("src/main/java/com/corbin/pocketagent/MemoryDb.kt").readText()
        assertTrue(db.contains("private const val VERSION = 34"))
        assertTrue(db.contains("oldVersion in 4 until 33"))
        assertTrue(db.contains("allowed_models TEXT NOT NULL DEFAULT ''"))
        assertTrue(db.contains("allowed_providers TEXT NOT NULL DEFAULT ''"))
        assertTrue(db.contains("normalizeAllowlistRaw"))
        val main = File("src/main/java/com/corbin/pocketagent/MainActivity.kt").readText()
        assertTrue(main.contains("LastModelUsed.set(this@MainActivity, activeBot.id, agent.lastUsed)"))
        val layout = File("src/main/res/layout/activity_main.xml").readText()
        assertTrue(layout.contains("android:id=\"@+id/modelText\""))
        LastModelUsed.clearForTests()
        LastModelUsed.setLabel(null, 2, "Gemini (gemini-fast)")
        assertEquals("Last step: Gemini (gemini-fast)", LastModelUsed.headerLine(null, 2, false))
        assertTrue(LastModelUsed.headerLine(null, 2, true).contains("Models: off"))
        val notes = File("src/main/java/com/corbin/pocketagent/ReleaseNotes.kt").readText()
        assertTrue(notes.contains("\"1.76.0\""))
        val gradle = File("build.gradle.kts").takeIf { it.exists() }?.readText() ?: File("app/build.gradle.kts").readText()
        assertTrue(gradle.contains("versionCode = 102"))
        assertTrue(gradle.contains("versionName = \"1.77.0\""))
    }

    @Test
    fun unknownModelIsDroppedSafelyWithPlainNote() {
        val cleaned = BotModelAllowlist.cleanModels("gone-model,gemini", shared)
        assertEquals(setOf("gemini"), cleaned.keys)
        assertEquals(listOf("gone-model"), cleaned.dropped)
        assertEquals(BotModelAllowlist.DROPPED_MODEL_NOTE, cleaned.note)
        val res = BotModelAllowlist.resolve(shared, bot(models = "gone-model,gemini"))
        assertEquals(listOf("gemini"), res.endpoints.map { it.provider })
        assertTrue(res.droppedNote.contains("no longer on this device"))
        // A list with only unknown models drops to nothing allowed and never calls a model.
        val onlyUnknown = BotModelAllowlist.resolve(shared, bot(models = "gone-model"))
        assertTrue(onlyUnknown.endpoints.isEmpty())
        assertTrue(onlyUnknown.stopped.contains("no allowed models"))
        assertTrue(onlyUnknown.droppedNote.contains("no longer on this device"))
        val cleanedProviders = BotModelAllowlist.cleanProviders("gone-provider,nvidia", shared)
        assertEquals(setOf("nvidia"), cleanedProviders.keys)
        assertEquals(BotModelAllowlist.DROPPED_PROVIDER_NOTE, cleanedProviders.note)
        val options = File("src/main/java/com/corbin/pocketagent/OptionsActivity.kt").readText()
        assertTrue(options.contains("BotModelAllowlist.DROPPED_MODEL_NOTE"))
        assertTrue(options.contains("BotModelAllowlist.DROPPED_PROVIDER_NOTE"))
    }
}
