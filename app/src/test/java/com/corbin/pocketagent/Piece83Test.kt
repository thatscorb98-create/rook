package com.corbin.pocketagent

import org.json.JSONArray
import org.json.JSONObject
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNotNull
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test
import java.io.File
import java.security.MessageDigest
import java.util.concurrent.CountDownLatch
import java.util.concurrent.CyclicBarrier
import java.util.concurrent.Executors
import java.util.concurrent.TimeUnit

/** Piece 83: real handoff queue, one taker race, live cards, expiry, cancel, local files, keys and migration. */
class Piece83Test {
    private val now = 1_800_000_000_000L
    private val phone = Machine("phone-1", "This phone", "phone", "1.79.0", now, false, now, false, 0L)
    private val laptop = Machine("laptop-corbin", "Corbin laptop", "desktop", "0.63.0", now, true, now, false, 0L)
    private val other = Machine("tablet-2", "Spare tablet", "phone", "1.79.0", now, false, now, false, 0L)

    private fun baseHandoff(target: Machine = laptop, asker: Machine = phone): Handoff {
        val settings = JSONObject().apply {
            put("source", "chat")
            put("machineChoice", target.id)
            put("machineReason", "You picked ${target.name}.")
        }
        return HandoffRules.newHandoff("h-1", "Save the handoff note in the laptop files", BotRules.ROOK_ID, "Rook", target, asker, settings, now)
    }

    private fun doneHandoff(): Handoff {
        val h = baseHandoff()
        val claimed = HandoffRules.claim(h, laptop.id, now + 5_000L)!!
        val running = HandoffRules.markRunning(claimed, laptop.id, now + 6_000L, "opening the file")
        val files = listOf(HandoffFile("handoff-proof.txt", "/home/corbin/Documents/handoff-proof.txt", laptop.id, laptop.name))
        return HandoffRules.finish(running, laptop.id, true, "Saved the handoff note on Corbin laptop.", files, now + 9_000L)
    }

    @Test
    fun queuedHandoffHasExactFieldsStateAndSanitizedSettings() {
        val raw = JSONObject().apply {
            put("source", "chat")
            put("botId", 1)
            put("apiKey", "sk-secret-value")
            put("password", "hunter2")
            put("geminiToken", "tok-123")
            put("nested", JSONObject().apply {
                put("safe", "kept")
                put("clientSecret", "do-not-travel")
                put("authHeader", "Bearer secret")
            })
            put("list", JSONArray().put(JSONObject().put("token", "nope").put("ok", true)))
        }
        val h = HandoffRules.newHandoff("h-42", "Do the job", 1L, "Rook", laptop, phone, raw, now, 77L)
        assertEquals("h-42", h.id)
        assertEquals(laptop.id, h.targetMachineId)
        assertEquals(laptop.name, h.targetMachineName)
        assertEquals(phone.id, h.askerMachineId)
        assertEquals(phone.name, h.askerMachineName)
        assertEquals(1L, h.botId)
        assertEquals("Rook", h.botName)
        assertEquals("Do the job", h.prompt)
        assertEquals(HandoffRules.STATE_QUEUED, h.state)
        assertEquals(now, h.queuedAt)
        assertEquals(HandoffRules.LIMIT_MS, h.expiresAt - h.queuedAt)
        assertEquals(77L, h.sourceRunId)
        val json = HandoffRules.toJson(h)
        for (field in listOf("id", "targetMachineId", "targetMachineName", "askerMachineId", "askerMachineName",
            "botId", "botName", "prompt", "settings", "queuedAt", "state", "takenBy", "takenAt", "startedAt",
            "progress", "progressAt", "result", "files", "cancelRequested", "cancelledBy", "cancelledAt",
            "missingKey", "updatedAt", "expiresAt")) {
            assertTrue("field $field", json.has(field))
        }
        val serialized = json.toString()
        assertFalse(serialized.contains("sk-secret-value"))
        assertFalse(serialized.contains("hunter2"))
        assertFalse(serialized.contains("tok-123"))
        assertFalse(serialized.contains("do-not-travel"))
        assertFalse(serialized.contains("Bearer secret"))
        assertFalse(serialized.contains("\"apiKey\""))
        assertFalse(serialized.contains("\"password\""))
        assertFalse(serialized.contains("\"clientSecret\""))
        assertEquals("chat", h.settings.optString("source"))
        assertEquals("kept", h.settings.getJSONObject("nested").optString("safe"))
        val back = HandoffRules.fromJson(json)
        assertEquals(h.id, back.id)
        assertEquals(h.prompt, back.prompt)
        assertEquals(h.state, back.state)
        assertEquals(h.queuedAt, back.queuedAt)
        assertEquals(h.expiresAt, back.expiresAt)
        assertEquals(h.targetMachineId, back.targetMachineId)
        assertEquals(h.askerMachineName, back.askerMachineName)
        assertEquals(h.sourceRunId, back.sourceRunId)
        assertEquals(h.settings.toString(), back.settings.toString())
        assertEquals(SyncRules.KINDS.last(), "handoffs")
    }

    @Test
    fun deviceTakesOnlyItemsForItself() {
        val h = baseHandoff(target = laptop, asker = phone)
        assertFalse(HandoffRules.claimableFor(h, phone.id, now + 1000L))
        assertFalse(HandoffRules.claimableFor(h, other.id, now + 1000L))
        assertTrue(HandoffRules.claimableFor(h, laptop.id, now + 1000L))
        assertNull(HandoffRules.claim(h, phone.id, now + 1000L))
        assertNull(HandoffRules.claim(h, other.id, now + 1000L))
        val taken = HandoffRules.claim(h, laptop.id, now + 1000L)
        assertNotNull(taken)
        assertEquals(HandoffRules.STATE_TAKEN, taken!!.state)
        assertEquals(laptop.id, taken.takenBy)
        assertEquals(now + 1000L, taken.takenAt)
        // Once taken nobody can take it again.
        assertNull(HandoffRules.claim(taken, laptop.id, now + 2000L))
    }

    private class SharedCasRemote : SyncRemote {
        private val lock = Any()
        var content: String? = null
        var sha: String? = null
        @Volatile var barrierActive = false
        private var firstReads = 0
        private val barrier = CyclicBarrier(2)

        constructor() : super()

        fun seed(h: Handoff, key: String) {
            val plain = SyncJson.canonicalRecords(HandoffRules.SYNC_KIND, listOf(HandoffRules.toRecord(h)))
            content = SyncCrypto.encrypt(plain, key)
            sha = hash(content!!)
            firstReads = 0
            barrierActive = true
        }

        private fun hash(s: String): String =
            MessageDigest.getInstance("SHA-256").digest(s.toByteArray()).joinToString("") { "%02x".format(it) }

        fun currentHandoff(key: String): Handoff {
            val plain = SyncCrypto.decrypt(content!!, key)
            val rec = SyncJson.parseRecords(HandoffRules.SYNC_KIND, plain).single()
            return HandoffRules.fromRecord(rec)!!
        }

        override fun ensureRepo(): RemoteResult<String> = RemoteResult.Ok("proof")

        override fun getFile(path: String): RemoteResult<RemoteFile?> {
            if (path != SyncRules.remotePath(HandoffRules.SYNC_KIND)) return RemoteResult.Ok(null)
            var wait = false
            val snap = synchronized(lock) {
                if (barrierActive && firstReads < 2) {
                    firstReads++
                    wait = true
                }
                content to sha
            }
            if (wait) {
                try { barrier.await(3, TimeUnit.SECONDS) } catch (e: Exception) { }
            }
            val c = snap.first
            return if (c == null) RemoteResult.Ok(null) else RemoteResult.Ok(RemoteFile(c, snap.second ?: ""))
        }

        override fun putFile(path: String, encrypted: String, sha: String?, message: String): RemoteResult<Unit> {
            if (path != SyncRules.remotePath(HandoffRules.SYNC_KIND)) return RemoteResult.Failed("wrong path")
            synchronized(lock) {
                if (content != null && sha != this.sha) return RemoteResult.Conflict("sha mismatch")
                if (content == null && !sha.isNullOrBlank()) return RemoteResult.Conflict("sha mismatch")
                content = encrypted
                this.sha = hash(encrypted)
                return RemoteResult.Ok(Unit)
            }
        }
    }

    @Test
    fun twoDevicesRacingProduceExactlyOneTaker() {
        val key = "piece83-test-key"
        val remote = SharedCasRemote()
        val h = baseHandoff(target = laptop, asker = phone)
        remote.seed(h, key)
        val pool = Executors.newFixedThreadPool(2)
        val ready = CountDownLatch(2)
        val go = CountDownLatch(1)
        val results = arrayOfNulls<HandoffClaim>(2)
        for (i in 0..1) {
            pool.submit {
                val transport = HandoffSyncTransport(remote, key)
                ready.countDown()
                go.await(3, TimeUnit.SECONDS)
                // Both devices are claiming the same shared queue item for its target in the race.
                results[i] = transport.claim(h.id, laptop.id, now + 3000L)
            }
        }
        assertTrue(ready.await(3, TimeUnit.SECONDS))
        go.countDown()
        pool.shutdown()
        assertTrue(pool.awaitTermination(8, TimeUnit.SECONDS))
        val taken = results.filterIsInstance<HandoffClaim.Taken>()
        val notYours = results.filterIsInstance<HandoffClaim.NotYours>()
        assertEquals("exactly one taker", 1, taken.size)
        assertEquals(1, notYours.size)
        assertEquals(0, results.count { it is HandoffClaim.Failed })
        assertEquals(HandoffRules.STATE_TAKEN, remote.currentHandoff(key).state)
        assertEquals(laptop.id, remote.currentHandoff(key).takenBy)
        // A later device sees taken and leaves it alone.
        val late = HandoffSyncTransport(remote, key).claim(h.id, laptop.id, now + 4000L)
        assertTrue(late is HandoffClaim.NotYours)
    }

    @Test
    fun askingDeviceShowsLiveProgressFinalResultAndFiles() {
        val h = baseHandoff()
        val queuedView = HandoffRules.runView(h, phone.id)
        assertEquals(RunQueueStatus.QUEUED, queuedView.status)
        assertTrue(queuedView.active)
        assertTrue(queuedView.note.contains("On Corbin laptop"))
        assertTrue(queuedView.note.contains("Queued at ${MachineRules.stamp(now)}"))
        assertEquals("Waiting for Corbin laptop", HandoffRules.activeLabel(h))

        val taken = HandoffRules.claim(h, laptop.id, now + 1000L)!!
        assertEquals(RunQueueStatus.RUNNING, HandoffRules.runView(taken, phone.id).status)
        assertEquals("Taken by Corbin laptop", HandoffRules.activeLabel(taken))
        val running = HandoffRules.markRunning(taken, laptop.id, now + 2000L, "opening the notes file")
        val live = HandoffRules.runView(running, phone.id)
        assertEquals(RunQueueStatus.RUNNING, live.status)
        assertTrue(live.active)
        assertTrue(live.note.contains("On Corbin laptop"))
        assertTrue(live.note.contains("opening the notes file"))
        assertEquals("opening the notes file", HandoffRules.activeLabel(running))
        // Runner card shows that it was taken from the asking phone.
        val runnerView = HandoffRules.runView(running, laptop.id)
        assertTrue(runnerView.note.contains("Taken from This phone"))

        val done = doneHandoff()
        val finalView = HandoffRules.runView(done, phone.id)
        assertEquals(RunQueueStatus.DONE, finalView.status)
        assertFalse(finalView.active)
        assertTrue(finalView.result.contains("Saved the handoff note on Corbin laptop."))
        assertTrue(finalView.result.contains("File on Corbin laptop: /home/corbin/Documents/handoff-proof.txt"))
        assertEquals("On Corbin laptop", HandoffRules.machineLine(done, phone.id))
        assertEquals("On Corbin laptop · Taken from This phone", HandoffRules.machineLine(done, laptop.id))
        // Files never get claimed on the asking phone or another machine.
        assertEquals(1, done.files.size)
        assertEquals(laptop.id, done.files[0].machineId)
        assertFalse(done.files.any { it.machineId == phone.id })
    }

    @Test
    fun missingMachineStaysQueuedWithQueuedTimeUntilLimit() {
        val h = baseHandoff(target = laptop, asker = phone)
        val staleLaptop = laptop.copy(lastSeen = now - 10 * 60_000L)
        assertFalse(MachineRules.reachable(staleLaptop, now + 2 * 60_000L))
        val stillQueued = HandoffRules.expireIfNeeded(h, now + 29 * 60_000L)
        assertEquals(HandoffRules.STATE_QUEUED, stillQueued.state)
        val view = HandoffRules.runView(stillQueued, phone.id)
        assertEquals(RunQueueStatus.QUEUED, view.status)
        assertTrue(view.active)
        assertTrue(view.note.contains("Queued at ${MachineRules.stamp(now)}"))
        assertEquals("Waiting for Corbin laptop", HandoffRules.activeLabel(stillQueued))
        // Piece 82's lost check no longer stops handoff rows; they stay waiting honestly.
        val machines = File("src/main/java/com/corbin/pocketagent/Machines.kt").readText()
        assertTrue(machines.contains("if (run.handoffId.isNotBlank()) continue"))
        val db = File("src/main/java/com/corbin/pocketagent/MemoryDb.kt").readText()
        assertTrue(db.contains("updateRunFromHandoff"))
        // A finished handoff card must not be marked undelivered again on the next poll.
        val runtime = File("src/main/java/com/corbin/pocketagent/Handoffs.kt").readText()
        assertTrue(runtime.contains("run.finishedAt == view.finishedAt) return"))
        assertFalse(runtime.contains("run.finishedAt == view.finishedAt && run.delivered == false) return"))
    }

    @Test
    fun untakenItemExpiresWithBothRetryOptions() {
        val h = baseHandoff(target = laptop, asker = phone)
        assertEquals(HandoffRules.STATE_QUEUED, HandoffRules.expireIfNeeded(h, now + HandoffRules.LIMIT_MS - 1L).state)
        val expired = HandoffRules.expireIfNeeded(h, now + HandoffRules.LIMIT_MS)
        assertEquals(HandoffRules.STATE_EXPIRED, expired.state)
        assertTrue(HandoffRules.isTerminal(expired))
        assertTrue(expired.result.contains("Retry here"))
        assertTrue(expired.result.contains("Retry there"))
        assertTrue(expired.result.contains("30 minutes"))
        assertTrue(HandoffRules.retryOffers(expired))
        assertEquals(RunQueueStatus.INTERRUPTED, HandoffRules.runStatus(expired))
        assertTrue(HandoffRules.retryNote(expired, true).contains("Retry here"))
        assertTrue(HandoffRules.retryNote(expired, true).contains("Retry there"))
        assertTrue(HandoffRules.retryNote(expired, false).contains("not reachable now"))
        // Both buttons are wired on the phone card.
        assertEquals("Retry here", HandoffRules.RETRY_HERE)
        assertEquals("Retry there", HandoffRules.RETRY_THERE)
        val adapter = File("src/main/java/com/corbin/pocketagent/ChatAdapter.kt").readText()
        assertTrue(adapter.contains("item.machineLost || item.retryOffers"))
        assertTrue(adapter.contains("R.id.agentRetryHere"))
        assertTrue(adapter.contains("R.id.agentRetryThere"))
        val main = File("src/main/java/com/corbin/pocketagent/MainActivity.kt").readText()
        assertTrue(main.contains("HandoffRules.retryOffers(oldHandoff)"))
        assertTrue(main.contains("db.clearRunHandoff(old.id)"))
        assertTrue(main.contains("HandoffRuntime.createHandoffRun("))
        // Cancelling an expired item is not changed by a late cancel.
        assertEquals(expired, HandoffRules.cancel(expired, phone.id, now + HandoffRules.LIMIT_MS + 1000L))
    }

    @Test
    fun cancelFromEitherSideEndsOnceAndBothCardsAgree() {
        val h = baseHandoff()
        val taken = HandoffRules.claim(h, laptop.id, now + 1000L)!!
        val running = HandoffRules.markRunning(taken, laptop.id, now + 2000L, "step one")
        val cancelledByAsker = HandoffRules.cancel(running, phone.id, now + 3000L)
        assertEquals(HandoffRules.STATE_CANCELLED, cancelledByAsker.state)
        assertTrue(cancelledByAsker.cancelRequested)
        assertEquals(phone.id, cancelledByAsker.cancelledBy)
        assertEquals("Cancelled.", cancelledByAsker.result)
        assertEquals(now + 3000L, cancelledByAsker.cancelledAt)
        assertTrue(HandoffRules.isTerminal(cancelledByAsker))
        assertEquals(cancelledByAsker, HandoffRules.cancel(cancelledByAsker, laptop.id, now + 4000L))
        // A runner that made progress at the same time must not overwrite the cancel.
        val laterProgress = HandoffRules.markProgress(running, laptop.id, "step two", now + 3500L)
        val merged = HandoffRules.mergeNewest(cancelledByAsker, laterProgress)
        assertEquals(HandoffRules.STATE_CANCELLED, merged.state)
        assertTrue(merged.cancelRequested)
        assertEquals(phone.id, merged.cancelledBy)
        assertEquals(now + 3000L, merged.cancelledAt)
        assertEquals("Cancelled.", HandoffRules.cardText(merged))
        assertEquals(merged, HandoffRules.mergeNewest(laterProgress, cancelledByAsker))
        // Cancel from the running side works the same way.
        val cancelledByRunner = HandoffRules.cancel(running, laptop.id, now + 5000L)
        assertEquals(HandoffRules.STATE_CANCELLED, cancelledByRunner.state)
        assertEquals(laptop.id, cancelledByRunner.cancelledBy)
        // A finished job is not silently rewritten by a late cancel.
        val done = doneHandoff()
        assertEquals(done, HandoffRules.cancel(done, phone.id, now + 20_000L))
        assertTrue(HandoffRules.cancel(cancelledByRunner, laptop.id, now + 6000L).finishedAt == now + 5000L)
        assertFalse(HandoffRules.retryOffers(cancelledByRunner))
        val adapter = File("src/main/java/com/corbin/pocketagent/ChatAdapter.kt").readText()
        assertTrue(adapter.contains("onHandoffCancel"))
        assertTrue(adapter.contains("stepCancel"))
    }

    @Test
    fun filesStayOnTheMachineThatMadeThemNoKeysTravelAndMissingKeyIsPlain() {
        val h = doneHandoff()
        assertEquals(1, h.files.size)
        assertEquals(laptop.id, h.files[0].machineId)
        assertEquals(laptop.name, h.files[0].machineName)
        val text = HandoffRules.cardText(h)
        assertTrue(text.contains("File on Corbin laptop: /home/corbin/Documents/handoff-proof.txt"))
        // A file tagged with another machine is never accepted into the runner's result.
        val claimed = HandoffRules.claim(baseHandoff(), laptop.id, now + 1000L)!!
        val running = HandoffRules.markRunning(claimed, laptop.id, now + 2000L, "writing")
        val filtered = HandoffRules.finish(running, laptop.id, true, "Done.", listOf(
            HandoffFile("phone.txt", "/phone/docs/phone.txt", phone.id, phone.name),
            HandoffFile("laptop.txt", "/home/corbin/Documents/laptop.txt", laptop.id, laptop.name)
        ), now + 3000L)
        assertEquals(listOf("/home/corbin/Documents/laptop.txt"), filtered.files.map { it.path })
        assertFalse(HandoffRules.cardText(filtered).contains("/phone/docs/phone.txt"))
        assertFalse(HandoffRules.toJson(filtered).toString().contains("phone.txt"))

        // A job never carries an API key or password. The runner uses its own local keys.
        val settings = JSONObject().apply {
            put("source", "chat"); put("apiKey", "sk-live-never"); put("password", "secret-pass")
        }
        val queued = HandoffRules.newHandoff("h-keys", "Use the key", 1, "Rook", laptop, phone, settings, now)
        val serialized = HandoffRules.toJson(queued).toString()
        assertFalse(serialized.contains("sk-live-never"))
        assertFalse(serialized.contains("secret-pass"))
        val src = File("src/main/java/com/corbin/pocketagent/Handoffs.kt").readText()
        assertFalse(src.contains("GOOGLE_GEMINI_API_KEY"))
        assertFalse(src.contains("NVIDIA_API_KEY"))
        assertFalse(src.contains("BuiltInKeys.normalEndpoints"))

        // The target has no key: plain words, no claim that it ran, and an offer to run here.
        val missing = HandoffRules.finish(running, laptop.id, false, "x", emptyList(), now + 4000L, missingKey = true)
        assertEquals(HandoffRules.STATE_FAILED, missing.state)
        assertTrue(missing.missingKey)
        assertEquals("Corbin laptop does not have the key this job needs. You can run it here instead.", missing.result)
        assertTrue(HandoffRules.missingKeyLine("Corbin laptop").contains("does not have the key this job needs"))
        assertTrue(HandoffRules.retryOffers(missing))
        assertTrue(HandoffRules.retryNote(missing, true).contains("Run it here"))
        val worker = File("src/main/java/com/corbin/pocketagent/RunQueue.kt").readText()
        assertTrue(worker.contains("HandoffRules.missingKeyLine"))
        assertTrue(worker.contains("missingKey = miss"))
    }

    private class FakeRecoverStore(vararg rows: RunRecord) : RunQueueStore {
        val rows = rows.toMutableList()
        override fun addRun(botId: Long, botName: String, prompt: String, source: String, startedAt: Long): Long = 0L
        override fun run(id: Long): RunRecord? = rows.firstOrNull { it.id == id }
        override fun activeRuns(): List<RunRecord> = rows.filter { it.status == RunQueueStatus.QUEUED || it.status == RunQueueStatus.RUNNING }
        override fun runs(limit: Int): List<RunRecord> = rows
        override fun findActiveRun(botId: Long, prompt: String): RunRecord? = null
        override fun updateRunProgress(id: Long, step: Int, lastNote: String) {}
        override fun finishRun(id: Long, status: String, result: String, finishedAt: Long, away: Boolean) {
            val i = rows.indexOfFirst { it.id == id }
            if (i >= 0) rows[i] = rows[i].copy(status = status, result = result, finishedAt = finishedAt, away = away)
        }
        override fun markRunNotified(id: Long) {}
        override fun markRunDelivered(id: Long) {}
        override fun clearRuns() = rows.clear()
    }

    @Test
    fun migrationMovesOldWaitingJobsToLocalDeviceAndRecoverySkipsHandoffs() {
        val db = File("src/main/java/com/corbin/pocketagent/MemoryDb.kt").readText()
        val gradle = File("app/build.gradle.kts").let { if (it.exists()) it else File("build.gradle.kts") }.readText()
        assertTrue(db.contains("private const val VERSION = 36"))
        assertTrue(db.contains("if (oldVersion < 36)"))
        assertTrue(db.contains("createHandoffsTable(db)"))
        assertTrue(db.contains("CREATE TABLE IF NOT EXISTS handoffs"))
        assertTrue(db.contains("ALTER TABLE run_queue ADD COLUMN handoff_id TEXT NOT NULL DEFAULT ''"))
        assertTrue(db.contains("UPDATE run_queue SET machine_id = ?, machine_name = ?, machine_choice = 'this'"))
        assertTrue(db.contains("This job was waiting on another machine. It will run here now."))
        assertTrue(db.contains("WHERE status = 'queued' AND machine_id != '' AND machine_id != 'this' AND machine_id != ?"))
        assertTrue(db.contains("handoff_id TEXT NOT NULL DEFAULT ''"))
        // Old columns are all still in run_queue.
        for (col in listOf("bot_id", "bot_name", "prompt", "started_at", "step", "last_note", "status", "result",
            "finished_at", "notified", "delivered", "away", "source", "action_log", "kind", "video_json",
            "machine_id", "machine_name", "machine_choice", "machine_reason", "machine_lost")) {
            assertTrue("old column $col kept", db.contains(col + " "))
        }
        assertTrue(db.contains("fun saveHandoff"))
        assertTrue(db.contains("fun allHandoffs"))
        assertTrue(gradle.contains("versionCode = 105"))
        assertTrue(gradle.contains("versionName = \"1.80.0\""))

        val oldWaiting = RunRecord(7, 1, "Rook", "old waiting job", now, 0, "", RunQueueStatus.QUEUED, "",
            0, false, false, false, "chat", machineId = laptop.id, machineName = laptop.name, machineChoice = laptop.id)
        val moved = HandoffRules.migrateWaitingRun(oldWaiting, phone.id, phone.name)
        assertEquals(phone.id, moved.machineId)
        assertEquals(phone.name, moved.machineName)
        assertEquals("this", moved.machineChoice)
        assertEquals("This job was waiting on another machine. It will run here now.", moved.machineReason)
        assertFalse(moved.machineLost)
        assertEquals(oldWaiting.prompt, moved.prompt)
        assertEquals(oldWaiting.id, moved.id)
        // Finished jobs and already-local jobs stay untouched.
        val finished = oldWaiting.copy(status = RunQueueStatus.DONE, result = "done")
        assertEquals(finished, HandoffRules.migrateWaitingRun(finished, phone.id, phone.name))
        val localJob = oldWaiting.copy(machineId = phone.id, machineName = phone.name)
        assertEquals(localJob, HandoffRules.migrateWaitingRun(localJob, phone.id, phone.name))

        // Recovery never starts a handoff row locally, but it does resume the migrated old waiting job.
        val handoffRow = oldWaiting.copy(id = 8, handoffId = "h-1", status = RunQueueStatus.QUEUED)
        val store = FakeRecoverStore(moved, handoffRow)
        val enqueued = ArrayList<Long>()
        RunQueueRules.recover(store, now, { enqueued.add(it.id) })
        assertEquals(listOf(7L), enqueued)
        assertTrue(RunQueueRules.recover(store, now) { }.isEmpty())
        val main = File("src/main/java/com/corbin/pocketagent/MainActivity.kt").readText()
        assertTrue(main.contains("HandoffRuntime.createHandoffRun("))
        assertTrue(main.contains("HandoffRuntime.cancelAsync("))
    }
}
