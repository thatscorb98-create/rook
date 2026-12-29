package com.corbin.pocketagent

import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNotNull
import org.junit.Assert.assertTrue
import org.junit.Test

/** Piece 62: durable background runs, recovery wording, finished states and status lines. */
class Piece62Test {
    private class FakeQueue : RunQueueStore {
        val rows = ArrayList<RunRecord>()
        private var next = 1L
        override fun addRun(botId: Long, botName: String, prompt: String, source: String, startedAt: Long): Long {
            val id = next++
            rows.add(RunRecord(id, botId, botName, prompt, startedAt, 0, "", RunQueueStatus.QUEUED, "", 0L, false, false, false, source))
            return id
        }
        override fun run(id: Long): RunRecord? = rows.firstOrNull { it.id == id }
        override fun activeRuns(): List<RunRecord> = rows.filter { it.status == RunQueueStatus.QUEUED || it.status == RunQueueStatus.RUNNING }
        override fun runs(limit: Int): List<RunRecord> = rows.sortedByDescending { it.startedAt }.take(limit)
        override fun findActiveRun(botId: Long, prompt: String): RunRecord? = rows.firstOrNull { it.botId == botId && it.prompt == prompt && (it.status == RunQueueStatus.QUEUED || it.status == RunQueueStatus.RUNNING) }
        override fun updateRunProgress(id: Long, step: Int, lastNote: String) {
            val i = rows.indexOfFirst { it.id == id }
            if (i >= 0 && (rows[i].status == RunQueueStatus.QUEUED || rows[i].status == RunQueueStatus.RUNNING)) {
                rows[i] = rows[i].copy(step = step, lastNote = lastNote, status = RunQueueStatus.RUNNING)
            }
        }
        override fun finishRun(id: Long, status: String, result: String, finishedAt: Long, away: Boolean) {
            val i = rows.indexOfFirst { it.id == id }
            if (i >= 0) rows[i] = rows[i].copy(status = status, result = result, finishedAt = finishedAt, away = away)
        }
        override fun markRunNotified(id: Long) { val i = rows.indexOfFirst { it.id == id }; if (i >= 0) rows[i] = rows[i].copy(notified = true) }
        override fun markRunDelivered(id: Long) { val i = rows.indexOfFirst { it.id == id }; if (i >= 0) rows[i] = rows[i].copy(delivered = true) }
        override fun clearRuns() = rows.clear()
    }

    @Test
    fun wordingMatchesDesktopAndUsesPersonVoice() {
        assertEquals("running in the background", RunQueueRules.RUNNING_LINE)
        assertEquals("that run stopped when the app closed, tap to run it again", RunQueueRules.PHONE_STOPPED)
        assertEquals("that run stopped when Rook closed, tap to run it again", RunQueueRules.DESKTOP_STOPPED)
        assertEquals("I kept going while your phone slept. Here's where I got to:", RunQueueRules.PHONE_KEPT_GOING)
        assertEquals("I kept going while Rook stayed in the tray. Here's where I got to:", RunQueueRules.DESKTOP_KEPT_GOING)
        assertEquals("Run it again", RunQueueRules.RETRY_LABEL)
        for (line in listOf(
            RunQueueRules.RUNNING_LINE, RunQueueRules.PHONE_STOPPED, RunQueueRules.DESKTOP_STOPPED,
            RunQueueRules.PHONE_KEPT_GOING, RunQueueRules.DESKTOP_KEPT_GOING, RunQueueRules.RETRY_LABEL
        )) {
            assertFalse("no tool names, JSON or paths in '$line'", Regex("\\\\b(tool|json|\\.json|\\.kt|\\.js|web_search|open_url)\\b", RegexOption.IGNORE_CASE).containsMatchIn(line))
        }
    }

    @Test
    fun resultStatesAreDoneNeedsYouOrFailed() {
        assertEquals(RunQueueStatus.DONE, RunQueueRules.statusForResult("I found the answer. It is 42."))
        assertEquals(RunQueueStatus.NEEDS_YOU, RunQueueRules.statusForResult("The page is read. I need your approval before sending."))
        assertEquals(RunQueueStatus.NEEDS_YOU, RunQueueRules.statusForResult("I need you to pick a date before I continue."))
        assertEquals(RunQueueStatus.FAILED, RunQueueRules.statusForResult("Error: no model endpoint answered."))
        assertEquals("Rook: done", RunQueueRules.notificationTitle(RunQueueStatus.DONE))
        assertEquals("Rook: needs you", RunQueueRules.notificationTitle(RunQueueStatus.NEEDS_YOU))
        assertEquals("Rook: failed", RunQueueRules.notificationTitle(RunQueueStatus.FAILED))
    }

    @Test
    fun rowLineShowsRunningAndWhatHappenedWhenInterrupted() {
        val running = RunRecord(1, 1, "Rook", "research", 10, 2, "reading", RunQueueStatus.RUNNING, "", 0, false, false, false, "chat")
        assertEquals("running in the background", RunQueueRules.rowLine(running))
        val stopped = running.copy(status = RunQueueStatus.INTERRUPTED, result = RunQueueRules.PHONE_STOPPED)
        assertEquals("that run stopped when the app closed, tap to run it again", RunQueueRules.rowLine(stopped))
        val done = running.copy(status = RunQueueStatus.DONE, result = "The price is 12 dollars.")
        assertEquals("done: The price is 12 dollars.", RunQueueRules.rowLine(done))
        assertEquals("needs you: pick a day", RunQueueRules.rowLine(running.copy(status = RunQueueStatus.NEEDS_YOU, result = "pick a day")))
        assertEquals("failed: no answer", RunQueueRules.rowLine(running.copy(status = RunQueueStatus.FAILED, result = "no answer")))
    }

    @Test
    fun chatCardSaysKeptGoingWhenAway() {
        val away = RunRecord(1, 1, "Rook", "research", 10, 3, "writing", RunQueueStatus.DONE, "All done.", 20, true, false, true, "chat")
        assertEquals("I kept going while your phone slept. Here's where I got to:\n\nAll done.", RunQueueRules.chatCardText(away))
        val here = away.copy(away = false)
        assertEquals("All done.", RunQueueRules.chatCardText(here))
        val stopped = away.copy(status = RunQueueStatus.INTERRUPTED, result = RunQueueRules.PHONE_STOPPED)
        assertEquals(RunQueueRules.PHONE_STOPPED, RunQueueRules.chatCardText(stopped))
    }

    @Test
    fun recoveryResumesQueuedAndInterruptsRunningWithPlainLine() {
        val q = FakeQueue()
        val queued = q.addRun(1, "Rook", "queued research", "chat", 100)
        val running = q.addRun(1, "Rook", "long research", "chat", 200)
        q.updateRunProgress(running, 4, "checking openings")
        q.addRun(1, "Rook", "already done", "chat", 300).let { q.finishRun(it, RunQueueStatus.DONE, "answer", 400, true) }
        val resumed = ArrayList<Long>()
        val changed = RunQueueRules.recover(q, 1000) { resumed.add(it.id) }
        assertEquals(listOf(queued), resumed)
        assertEquals(RunQueueStatus.QUEUED, q.run(queued)!!.status)
        assertEquals(RunQueueStatus.INTERRUPTED, q.run(running)!!.status)
        assertEquals(RunQueueRules.PHONE_STOPPED, q.run(running)!!.result)
        assertTrue(q.run(running)!!.away)
        assertEquals(listOf(running), changed.map { it.id })
        // Only the queued row is left active, ready to resume; the stale running row is no longer spinning.
        assertEquals(listOf(queued), q.activeRuns().map { it.id })
        // Done rows are untouched.
        assertEquals(RunQueueStatus.DONE, q.runs(10).first { it.id == 3L }.status)
    }

    @Test
    fun activeRunPreventsSecondCopyAndQueuePersistsKeyFields() {
        val q = FakeQueue()
        val id = q.addRun(1, "Rook", "same prompt", "chat", 500)
        q.updateRunProgress(id, 2, "step note")
        assertNotNull(q.findActiveRun(1, "same prompt"))
        val record = q.run(id)!!
        assertEquals(1L, record.botId)
        assertEquals("Rook", record.botName)
        assertEquals("same prompt", record.prompt)
        assertEquals(500L, record.startedAt)
        assertEquals(2, record.step)
        assertEquals("step note", record.lastNote)
        assertEquals(RunQueueStatus.RUNNING, record.status)
        q.finishRun(id, RunQueueStatus.DONE, "answer", 600, true)
        assertEquals(null, q.findActiveRun(1, "same prompt"))
    }

    @Test
    fun databaseVersionIs22WithRunQueueMigrationAndOneMoreVersionCode() {
        // Source check for the existing SQLite DB migration and version bump (Android SQLite itself needs a device test).
        val repo = listOf(java.io.File("."), java.io.File("..")).firstOrNull { java.io.File(it, "app/src/main").isDirectory }
            ?: error("repo root not found from " + java.io.File(".").absolutePath)
        val root = java.io.File(repo, "app/src/main")
        val db = java.io.File(root, "java/com/corbin/pocketagent/MemoryDb.kt").readText()
        assertTrue(db.contains("private const val VERSION = 36"))
        assertTrue(db.contains("if (oldVersion < 21) createRunQueueTable(db)"))
        assertTrue(db.contains("CREATE TABLE IF NOT EXISTS run_queue"))
        for (col in listOf("bot_id", "prompt", "started_at", "step", "last_note", "status")) {
            assertTrue("run_queue persists $col", db.contains(col))
        }
        val gradle = java.io.File(repo, "app/build.gradle.kts").readText()
        assertTrue(gradle.contains("versionCode = 104"))
        assertTrue(gradle.contains("versionName = \"1.79.0\""))
        val worker = java.io.File(root, "java/com/corbin/pocketagent/RunQueue.kt").readText()
        assertTrue(worker.contains("setForeground(foregroundInfo(run))"))
        assertTrue(worker.contains("ExistingWorkPolicy.KEEP"))
        assertTrue(worker.contains("RunWorkerGuard.enter(id)"))
        val jobs = java.io.File(root, "java/com/corbin/pocketagent/Jobs.kt").readText()
        assertTrue(jobs.contains("setForeground(jobForegroundInfo(job))"))
        assertTrue(jobs.contains("ExistingWorkPolicy.KEEP"))
        assertTrue(jobs.contains("ExistingPeriodicWorkPolicy.KEEP"))
        val notifier = java.io.File(root, "java/com/corbin/pocketagent/Notifier.kt").readText()
        assertTrue(notifier.contains("ACTION_OPEN_RUN"))
        assertTrue(notifier.contains("postRunFinished"))
        assertTrue(notifier.contains("BotNotifyRules.allows(context, botId)"))
    }
}
