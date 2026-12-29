package com.corbin.pocketagent

import kotlinx.coroutines.runBlocking
import org.json.JSONArray
import org.json.JSONObject
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test
import java.io.File

/** Piece 87: teach by recording, step editing, plain replay lines, approval stop and the channel fence. */
class Piece87Test {
    private class NullWeb : WebOps {
        override suspend fun open(url: String) = PageInfo(url, "Title", "", null)
        override suspend fun readPage() = ""
        override suspend fun click(target: String) = ""
        override suspend fun typeInto(field: String, text: String) = ""
        override suspend fun scroll(direction: String) = ""
        override suspend fun waitFor(ms: Long?, text: String?) = ""
        override suspend fun goBack() = ""
        override suspend fun describe() = ""
        override suspend fun uploadFile(field: String, file: File) = ""
    }

    private fun step(
        id: String = "s1", tool: String, args: JSONObject = JSONObject(),
        line: String, result: String = "", ask: JSONObject = JSONObject()
    ) = RoutineStep(id, tool, args, result, line, ask)

    @Test fun stepListRoundTripEditDeleteReorderAndAsk() {
        val backend = InMemoryBackend()
        val first = step("s1", "read_file", JSONObject().put("name", "notes.txt"), "reading the note", "Hello")
        val second = step("s2", "list_files", JSONObject(), "listing files")
        val id = backend.addTaughtRoutine(TaughtRoutine(0L, "Read my note", "Reads one saved note", 1L, 2L, listOf(first, second)))
        assertTrue(id > 0L)

        val loaded = backend.taughtRoutines(1L, 2L).single()
        assertEquals(listOf("s1", "s2"), loaded.steps.map { it.id })
        assertEquals("Hello", loaded.steps[0].result)

        // Edit an input, mark it asked-for at run time, resolve it with a new value.
        var edited = TaughtRoutineRules.editStepArgs(loaded.steps[0], JSONObject().put("name", "court.txt"))
        edited = TaughtRoutineRules.setAsk(edited, "name", "file name")
        assertEquals("court.txt", edited.args.getString("name"))
        assertTrue(TaughtRoutineRules.missingInputs(edited, emptyMap()).any { it.first == "name" })
        assertEquals("new.txt", TaughtRoutineRules.resolveArgs(edited, mapOf("name" to "new.txt")).getString("name"))

        // Reorder and delete a step.
        val moved = TaughtRoutineRules.moveStep(listOf(edited, second), "s2", -1)
        assertEquals(listOf("s2", "s1"), moved.map { it.id })
        val left = TaughtRoutineRules.deleteStep(moved, "s2")
        assertEquals(listOf("s1"), left.map { it.id })

        // Save the changed step list and read it back.
        val updated = TaughtRoutineRules.normalize(loaded.copy(steps = left, updatedAt = 2000L))
        assertTrue(backend.updateTaughtRoutine(updated))
        val again = backend.taughtRoutine(id)!!
        assertEquals(1, again.steps.size)
        assertEquals("court.txt", again.steps[0].args.getString("name"))
        assertEquals("file name", again.steps[0].ask.getString("name"))
        assertTrue(backend.deleteTaughtRoutine(id))
        assertNull(backend.taughtRoutine(id))
    }

    @Test fun jsonRoundTripAndSyncKindCarriesChannelAndSteps() {
        val routine = TaughtRoutine(
            7L, "Read my note", "Reads one saved note", 1L, 4L,
            listOf(step("s1", "read_file", JSONObject().put("name", "notes.txt"), "reading the note", "Hello")), 100L, 200L
        )
        val back = TaughtRoutine.fromJson(routine.toJson())!!
        assertEquals(routine.id, back.id)
        assertEquals(routine.name, back.name)
        assertEquals(routine.channelId, back.channelId)
        assertEquals(1, back.steps.size)
        assertEquals("read_file", back.steps[0].tool)
        assertEquals("notes.txt", back.steps[0].args.getString("name"))
        assertTrue(SyncRules.KINDS.contains("routines"))
        val data = JSONObject().apply {
            put("name", routine.name); put("description", routine.description)
            put("botId", routine.botId); put("channelId", routine.channelId)
            put("steps", JSONArray().put(routine.steps[0].toJson()))
            put("createdAt", routine.createdAt); put("updatedAt", routine.updatedAt)
        }
        val rec = SyncRecord("dA-routines-7", 200L, false, data)
        val plain = SyncJson.canonicalRecords("routines", listOf(rec))
        val parsed = SyncJson.parseRecords("routines", plain).single()
        assertEquals(4L, parsed.data.getLong("channelId"))
        assertEquals("read_file", parsed.data.getJSONArray("steps").getJSONObject(0).getString("tool"))
        assertEquals(plain, SyncJson.canonicalRecords("routines", listOf(parsed)))
    }

    @Test fun channelFenceHidesRoutineFromAnotherChannel() {
        val court = TaughtRoutine(1L, "Court bundle", "Reads the court note", 1L, 2L, listOf(step(tool = "list_files", line = "listing files")))
        val finance = TaughtRoutine(2L, "Finance check", "Reads the finance note", 1L, 3L, listOf(step(tool = "list_files", line = "listing files")))
        val all = listOf(court, finance)
        assertEquals(listOf("Court bundle"), TaughtRoutineRules.channelRoutines(all, 1L, 2L).map { it.name })
        assertEquals("Court bundle", TaughtRoutineRules.findAskedRoutine("do the thing i showed you", all, 1L, 2L)?.name)
        assertNull(TaughtRoutineRules.findAskedRoutine("do the thing i showed you", all, 1L, 4L))
        assertTrue(TaughtRoutineRules.matchesRequest("Finance check", all, 1L, 2L).isEmpty())
        assertNull(TaughtRoutineRules.findAskedRoutine("do the thing i showed you", all, 2L, 3L))
    }

    @Test fun plainWordLinesUseStepNumbersAndNeverRawToolText() {
        val s = step("s1", "open_url", JSONObject().put("url", "https://example.com/a"), "opening example.com a")
        assertEquals("step 2 of 5: opening example.com a", TaughtRoutineRules.stepLine(2, 5, s))
        assertEquals("step 1 of 1: listing files", TaughtRoutineRules.stepLine(1, 1, step(tool = "list_files", line = "Listing files")))
        assertFalse(TaughtRoutineRules.stepLine(1, 1, s).contains("open_url"))
        assertFalse(TaughtRoutineRules.stepLine(1, 1, s).contains("https://"))
    }

    @Test fun replayRunsReadOnlyStepsInOrderAndStopsAtApproval() = runBlocking {
        val dir = java.nio.file.Files.createTempDirectory("p87").toFile()
        val tools = ToolRunner(MemoryService(InMemoryBackend()), FileStore(File(dir, "docs"), File(dir, "temp")), web = NullWeb())
        val safe = TaughtRoutine(
            1L, "List files", "Lists files", 1L, 1L,
            listOf(step("s1", "list_files", line = "listing files"))
        )
        val lines = mutableListOf<String>()
        val ok = RoutineReplay.run(safe, tools = tools) { lines.add(it) }
        assertTrue(ok.ok)
        assertEquals(listOf("step 1 of 1: listing files"), lines)
        assertEquals(lines, ok.lines)

        val pay = TaughtRoutine(
            2L, "Make a payment link", "Creates a payment link", 1L, 1L,
            listOf(
                step("s1", "stripe_payment_link", JSONObject().put("amount", 300).put("description", "Test"), "creating a payment link"),
                step("s2", "list_files", line = "listing files")
            )
        )
        val stopped = RoutineReplay.run(pay, tools = tools)
        assertFalse(stopped.ok)
        assertTrue(stopped.needsApproval)
        assertEquals(1, stopped.stoppedAt)
        assertEquals("Replay stopped at step 1 of 2: creating a payment link always needs a fresh approval. Nothing was done.", stopped.message)
        assertEquals(1, stopped.lines.size)
        assertTrue(TaughtRoutineRules.needsFreshApproval("stripe_payment_link"))
        assertTrue(TaughtRoutineRules.needsFreshApproval("send_email"))
        assertTrue(TaughtRoutineRules.needsFreshApproval("delete_file"))
        assertTrue(TaughtRoutineRules.needsFreshApproval("write_file"))
        assertFalse(TaughtRoutineRules.needsFreshApproval("read_file"))
        assertFalse(TaughtRoutineRules.needsFreshApproval("list_files"))
    }

    @Test fun missingAskedInputStopsBeforeToolAndNamesPrompt() = runBlocking {
        val dir = java.nio.file.Files.createTempDirectory("p87b").toFile()
        val tools = ToolRunner(MemoryService(InMemoryBackend()), FileStore(File(dir, "docs"), File(dir, "temp")), web = NullWeb())
        val ask = JSONObject().put("name", "file name")
        val routine = TaughtRoutine(
            3L, "Read note", "Reads a saved note", 1L, 1L,
            listOf(step("s1", "read_file", JSONObject().put("name", "notes.txt"), "reading the note", ask = ask))
        )
        val res = RoutineReplay.run(routine, inputs = emptyMap(), tools = tools)
        assertFalse(res.ok)
        assertFalse(res.needsApproval)
        assertTrue(res.message.contains("needs a value for file name"))
        assertTrue(res.message.contains("step 1 of 1"))
    }
}
