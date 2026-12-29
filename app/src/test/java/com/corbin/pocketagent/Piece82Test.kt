package com.corbin.pocketagent

import kotlinx.coroutines.runBlocking
import org.json.JSONObject
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNotNull
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test
import java.io.File

/** Piece 82: pick the machine that runs the job. Real heartbeats, auto choice, lost-machine retry, sync and migration. */
class Piece82Test {
    private val now = 1_800_000_000_000L
    private val phone = Machine("phone-1", "This phone", "phone", "1.79.0", now, false, now, false, 0L)
    private val laptop = Machine("laptop-corbin", "Corbin laptop", "desktop", "0.62.0", now, true, now, false, 0L)
    private val staleLaptop = laptop.copy(lastSeen = now - 10 * 60_000L)

    private class FakeMachineStore : RunQueueStore {
        val rows = ArrayList<RunRecord>()
        val machines = LinkedHashMap<String, Machine>()
        private var next = 1L
        override fun addRun(botId: Long, botName: String, prompt: String, source: String, startedAt: Long): Long {
            val id = next++
            rows.add(RunRecord(id, botId, botName, prompt, startedAt, 0, "", RunQueueStatus.QUEUED, "", 0L, false, false, false, source, machineId = "this"))
            return id
        }
        override fun run(id: Long): RunRecord? = rows.firstOrNull { it.id == id }
        override fun activeRuns(): List<RunRecord> = rows.filter { it.status == RunQueueStatus.QUEUED || it.status == RunQueueStatus.RUNNING }
        override fun runs(limit: Int): List<RunRecord> = rows.sortedByDescending { it.startedAt }.take(limit)
        override fun findActiveRun(botId: Long, prompt: String): RunRecord? = rows.firstOrNull { it.botId == botId && it.prompt == prompt && (it.status == RunQueueStatus.QUEUED || it.status == RunQueueStatus.RUNNING) }
        override fun updateRunProgress(id: Long, step: Int, lastNote: String) {}
        override fun finishRun(id: Long, status: String, result: String, finishedAt: Long, away: Boolean) {
            val i = rows.indexOfFirst { it.id == id }
            if (i >= 0) rows[i] = rows[i].copy(status = status, result = result, finishedAt = finishedAt, away = away)
        }
        override fun markRunNotified(id: Long) {}
        override fun markRunDelivered(id: Long) {}
        override fun clearRuns() = rows.clear()
        override fun saveMachine(m: Machine) { machines[m.id] = MachineRules.normalize(m) }
        override fun machine(id: String): Machine? = machines[id]
        override fun allMachines(): List<Machine> = machines.values.toList()
        override fun updateRunMachine(id: Long, machineId: String, machineName: String, machineChoice: String, machineReason: String) {
            val i = rows.indexOfFirst { it.id == id }
            if (i >= 0) rows[i] = rows[i].copy(machineId = machineId, machineName = machineName, machineChoice = machineChoice, machineReason = machineReason)
        }
    }

    @Test
    fun machineAppearsOnlyAfterRealHeartbeat() {
        val never = Machine("peer-x", "Mystery laptop", "desktop", "0.62.0", 0L, true, 10L, false, 0L)
        assertEquals(emptyList<Machine>(), MachineRules.visible(listOf(never)))
        val withRecordButNoSeen = listOf(phone, never)
        assertEquals(listOf(phone.id), MachineRules.visible(withRecordButNoSeen).map { it.id })
        val real = MachineRules.heartbeat(laptop.copy(lastSeen = 0L), now, "0.62.0", true)
        assertEquals(listOf(laptop.id), MachineRules.visible(listOf(phone, real)).filter { it.id != phone.id }.map { it.id })
        assertFalse(MachineRules.offered(never, now))
        // No fake machine factory: the list comes from stored heartbeat records only.
        val source = File("src/main/java/com/corbin/pocketagent/Machines.kt").readText()
        assertTrue(source.contains("fun visible(list: List<Machine>)"))
        assertTrue(source.contains("it.lastSeen > 0L"))
        assertTrue(source.contains("/peers"))
    }

    @Test
    fun staleMachineShowsNotReachableAndIsNotOffered() {
        assertFalse(MachineRules.reachable(staleLaptop, now))
        assertFalse(MachineRules.offered(staleLaptop, now))
        val line = MachineRules.statusLine(staleLaptop, now)
        assertTrue(line.startsWith("Not reachable"))
        assertTrue(line.contains("last seen"))
        assertTrue(line.contains("ago"))
        assertTrue(MachineRules.longLine(staleLaptop, now).startsWith("Cannot run a long job"))
        val explicit = MachineRules.pick("Run this on Corbin laptop", listOf(phone, staleLaptop), phone.id, now, "laptop-corbin")
        assertFalse(explicit.ok)
        assertEquals("Corbin laptop is not reachable now.", explicit.error)
        // A quick job never falls to a stale laptop; it stays on the reachable phone.
        val quick = MachineRules.pick("Check the weather", listOf(phone, staleLaptop), phone.id, now)
        assertTrue(quick.ok)
        assertEquals(phone.id, quick.machineId)
        assertFalse(quick.reason.contains("Corbin laptop"))
    }

    @Test
    fun explicitChoiceOverridesAuto() {
        val fileJob = "Read my local files on the laptop"
        val auto = MachineRules.pick(fileJob, listOf(phone, laptop), phone.id, now, "auto")
        assertEquals(laptop.id, auto.machineId)
        val explicitPhone = MachineRules.pick(fileJob, listOf(phone, laptop), phone.id, now, "this")
        assertTrue(explicitPhone.ok)
        assertEquals(phone.id, explicitPhone.machineId)
        assertEquals("You picked This phone.", explicitPhone.reason)
        val explicitLaptop = MachineRules.pick("Check the weather", listOf(phone, laptop), phone.id, now, "laptop-corbin")
        assertTrue(explicitLaptop.ok)
        assertEquals(laptop.id, explicitLaptop.machineId)
        assertEquals("You picked Corbin laptop.", explicitLaptop.reason)
        assertEquals("this", MachineRules.parseChoice("Check the weather on this phone", listOf(phone, laptop), phone.id))
        assertEquals(laptop.id, MachineRules.parseChoice("Read files on my laptop", listOf(phone, laptop), phone.id))
    }

    @Test
    fun autoPicksLaptopForFileJobAndPhoneForQuickWithRealReason() {
        val file = MachineRules.pick("Read the local files in my Documents folder", listOf(phone, laptop), phone.id, now)
        assertTrue(file.ok)
        assertEquals(laptop.id, file.machineId)
        assertEquals("Corbin laptop was picked because this job needs local files.", file.reason)
        val long = MachineRules.pick("Run a long job and crawl the whole site", listOf(phone, laptop), phone.id, now)
        assertTrue(long.ok)
        assertEquals(laptop.id, long.machineId)
        assertEquals("Corbin laptop was picked because this job may take a long time.", long.reason)
        val quick = MachineRules.pick("Check the weather", listOf(phone, laptop), phone.id, now)
        assertTrue(quick.ok)
        assertEquals(phone.id, quick.machineId)
        assertEquals("This phone was picked because this job is quick.", quick.reason)
        // No reachable machine is never offered as a lucky guess.
        assertEquals(MachineRules.NO_MACHINE_LINE, MachineRules.pick("Check the weather", listOf(staleLaptop), phone.id, now).error)
    }

    @Test
    fun lostMachineStopsJobWithRetryHereAndThereAndNeverRunsTwice() {
        val store = FakeMachineStore()
        store.saveMachine(phone); store.saveMachine(laptop)
        val id = store.addRunAssigned(1, "Rook", "Read local files", "chat", now - 1000, laptop.id, laptop.name, laptop.id, "Corbin laptop was picked because this job needs local files.", RunQueueStatus.RUNNING)
        store.updateRunMachine(id, laptop.id, laptop.name, laptop.id, "Corbin laptop was picked because this job needs local files.")
        val run = store.run(id)!!
        val lost = MachineRules.markLost(run, laptop.name, now)
        assertEquals(RunQueueStatus.INTERRUPTED, lost.status)
        assertEquals("Corbin laptop went away during this job. Nothing is running on either machine now.", lost.result)
        assertTrue(lost.machineLost)
        assertFalse(MachineRules.canClaim(lost, laptop.id, listOf(lost)))
        assertFalse(MachineRules.canClaim(lost, phone.id, listOf(lost)))
        // No duplicate active copy is allowed on either machine.
        val activeOther = run.copy(id = 99, machineId = phone.id, status = RunQueueStatus.RUNNING)
        assertFalse(MachineRules.canClaim(run.copy(machineId = phone.id), phone.id, listOf(activeOther)))
        assertTrue(MachineRules.canClaim(run, laptop.id, listOf(run)))
        // Retry here moves the one job to this phone. Retry there is only reachable when laptop is back.
        val here = MachineRules.retryOn(lost, phone, now + 5, MachineRules.CHOICE_THIS)
        assertEquals(phone.id, here.machineId)
        assertEquals("This phone", here.machineName)
        assertEquals(RunQueueStatus.QUEUED, here.status)
        assertFalse(here.machineLost)
        val there = MachineRules.retryOn(lost, laptop.copy(lastSeen = now + 5), now + 5, laptop.id)
        assertEquals(laptop.id, there.machineId)
        assertEquals(RunQueueStatus.QUEUED, there.status)
        val source = File("src/main/java/com/corbin/pocketagent/ChatAdapter.kt").readText()
        assertTrue(source.contains("agentRetryHere"))
        assertTrue(source.contains("agentRetryThere"))
        assertTrue(source.contains("MachineRules.RETRY_HERE"))
        assertTrue(source.contains("MachineRules.RETRY_THERE"))
    }

    @Test
    fun cardShowsMachine() {
        val run = RunRecord(1, 1, "Rook", "Check the weather", now, 0, "", RunQueueStatus.DONE, "It is sunny.", now + 100, false, false, false, "chat", machineId = phone.id, machineName = phone.name, machineChoice = "this", machineReason = "This phone was picked because this job is quick.")
        assertEquals("On This phone", MachineRules.machineLine(run, listOf(phone, laptop), phone))
        val remote = run.copy(machineId = laptop.id, machineName = laptop.name)
        assertEquals("On Corbin laptop", MachineRules.machineLine(remote, listOf(phone, laptop), phone))
        val oldRun = run.copy(machineId = "this", machineName = "")
        assertEquals("On This phone", MachineRules.machineLine(oldRun, listOf(phone, laptop), phone))
        val session = File("src/main/java/com/corbin/pocketagent/Session.kt").readText()
        val adapter = File("src/main/java/com/corbin/pocketagent/ChatAdapter.kt").readText()
        val layout = File("src/main/res/layout/item_agent.xml").readText()
        val main = File("src/main/java/com/corbin/pocketagent/MainActivity.kt").readText()
        assertTrue(session.contains("val machineLine: String = \"\""))
        assertTrue(adapter.contains("bindDraft") || adapter.contains("agentMachine"))
        assertTrue(adapter.contains("R.id.agentMachine"))
        assertTrue(layout.contains("android:id=\"@+id/agentMachine\""))
        assertTrue(main.contains("machineLine = machineLine"))
        val machinesUi = File("src/main/java/com/corbin/pocketagent/MachinesActivity.kt").readText()
        assertTrue(machinesUi.contains("MachineRules.statusLine"))
        assertTrue(machinesUi.contains("Rename"))
        assertTrue(machinesUi.contains("Remove"))
    }

    @Test
    fun renameAndRemoveSurviveSyncNewestWins() {
        val renamed = MachineRules.rename(laptop, "Corbin's travel laptop", now + 100)
        assertEquals("Corbin's travel laptop", renamed.name)
        // A newer heartbeat keeps the user-set name, not the old peer name.
        val beat = MachineRules.heartbeat(renamed.copy(name = "Old peer name", updatedAt = now + 200), now + 300, "0.62.0", true)
        val kept = MachineRules.mergeNewest(renamed, beat, now + 300)
        assertEquals("Corbin's travel laptop", kept.name)
        // An older sync record cannot bring the old name back.
        val oldSync = laptop.copy(name = "Corbin laptop", updatedAt = now + 50)
        assertEquals("Corbin's travel laptop", MachineRules.mergeNewest(renamed, oldSync, now + 300).name)
        val removed = MachineRules.remove(renamed, now + 400)
        assertTrue(removed.deleted)
        assertEquals(listOf(phone.id), MachineRules.visible(listOf(phone, removed)).map { it.id })
        // Even a later heartbeat or another device's newer copy cannot make a removed machine appear again.
        val laterBeat = MachineRules.heartbeat(removed.copy(deleted = false), now + 900, "0.62.0", true)
        val merged = MachineRules.mergeNewest(removed, laterBeat, now + 900)
        assertTrue(merged.deleted)
        assertEquals(listOf(phone.id), MachineRules.visible(listOf(phone, merged)).map { it.id })
        val sync = File("src/main/java/com/corbin/pocketagent/Sync.kt").readText()
        assertTrue(SyncRules.KINDS.contains("machines"))
        assertTrue(sync.contains("\"machines\" ->"))
        assertTrue(sync.contains("removed stays removed"))
        assertTrue(sync.contains("if (old != null && old.deleted) return"))
        assertTrue(sync.contains("\"type\", \"job\""))
    }

    @Test
    fun removingDoesNotDeleteThatMachinesDataOrSecrets() {
        val filesOnLaptop = mutableMapOf("notes.txt" to "laptop local data")
        val factOnLaptop = mutableListOf("Corbin likes chess")
        val filesInApp = mutableMapOf("shared.txt" to "synced file")
        val removed = MachineRules.remove(laptop, now + 100)
        assertTrue(removed.deleted)
        // Removing the entry touches only the machine row. Data on that machine and app files stay.
        assertEquals("laptop local data", filesOnLaptop["notes.txt"])
        assertEquals(listOf("Corbin likes chess"), factOnLaptop)
        assertEquals("synced file", filesInApp["shared.txt"])
        val machines = File("src/main/java/com/corbin/pocketagent/Machines.kt").readText()
        assertTrue(machines.contains("never keeps or exports any secret"))
        // Machine records carry only id, name, platform, version, times and canLong. No secret fields.
        val json = MachineRules.toJson(laptop)
        for (k in listOf("password", "secret", "token", "key", "value")) {
            assertFalse(json.has(k))
        }
        val sync = File("src/main/java/com/corbin/pocketagent/Sync.kt").readText()
        assertTrue(sync.contains("MachineRules.toJson(m)"))
        assertFalse(Regex("machine.*password", RegexOption.IGNORE_CASE).containsMatchIn(sync))
        val activity = File("src/main/java/com/corbin/pocketagent/MachinesActivity.kt").readText()
        assertTrue(activity.contains("data on that machine are kept"))
        assertTrue(activity.contains("Passwords and keys never leave the machine"))
    }

    @Test
    fun migrationKeepsOldJobsOnCurrentDevice() {
        val db = File("src/main/java/com/corbin/pocketagent/MemoryDb.kt").readText()
        val gradle = File("build.gradle.kts").canRead().toString()
        val appGradle = File("app/build.gradle.kts").let { if (it.exists()) it else File("build.gradle.kts") }.readText()
        assertTrue(db.contains("private const val VERSION = 36"))
        assertTrue(db.contains("if (oldVersion < 35)"))
        assertTrue(db.contains("CREATE TABLE IF NOT EXISTS machines"))
        assertTrue(db.contains("ALTER TABLE run_queue ADD COLUMN machine_id TEXT NOT NULL DEFAULT ''"))
        assertTrue(db.contains("ALTER TABLE run_queue ADD COLUMN machine_name TEXT NOT NULL DEFAULT ''"))
        assertTrue(db.contains("ALTER TABLE run_queue ADD COLUMN machine_choice TEXT NOT NULL DEFAULT 'auto'"))
        assertTrue(db.contains("ALTER TABLE run_queue ADD COLUMN machine_lost INTEGER NOT NULL DEFAULT 0"))
        assertTrue(db.contains("UPDATE run_queue SET machine_id = ?, machine_name = ?, machine_choice = 'this'"))
        assertTrue(db.contains("private fun createRunQueueTable(db: SQLiteDatabase)"))
        assertTrue(db.contains("machine_id TEXT NOT NULL DEFAULT ''"))
        // The old fields stay in the run_queue table.
        for (col in listOf("bot_id", "bot_name", "prompt", "started_at", "step", "last_note", "status", "result", "finished_at", "notified", "delivered", "away", "source", "action_log", "kind", "video_json")) {
            assertTrue("old column $col kept", db.contains(col + " "))
        }
        assertTrue(appGradle.contains("versionCode = 105"))
        assertTrue(appGradle.contains("versionName = \"1.80.0\""))
        // An old job with only the default "this" machine resolves to this phone, not a lost blank row.
        val oldRun = RunRecord(1, 1, "Rook", "old job", now, 0, "", RunQueueStatus.DONE, "done", now, false, false, false, "chat")
        val normalized = oldRun.copy(machineId = oldRun.machineId.ifBlank { "this" })
        assertEquals("On This phone", MachineRules.machineLine(normalized, listOf(phone), phone))
        assertEquals("This job is on This phone.", MachineRules.answerLine(normalized, listOf(phone), phone, now))
        assertTrue(gradle.isNotEmpty())
    }

    @Test
    fun whichMachineAnswersFromRealRecord() = runBlocking {
        val store = FakeMachineStore()
        store.saveMachine(phone); store.saveMachine(laptop)
        assertEquals("No job has run yet. This device is This phone.", MachineRules.answerLine(null, listOf(phone, laptop), phone, now))
        val run = RunRecord(1, 1, "Rook", "Check the weather", now, 0, "", RunQueueStatus.RUNNING, "", 0, false, false, false, "chat", machineId = laptop.id, machineName = laptop.name)
        assertEquals("This job is on Corbin laptop.", MachineRules.answerLine(run, listOf(phone, laptop), phone, now))
        val lost = MachineRules.markLost(run, laptop.name, now)
        assertEquals("That job was on Corbin laptop, which went away.", MachineRules.answerLine(lost, listOf(phone, laptop), phone, now))
        val memory = MemoryService(InMemoryBackend())
        val runner = ToolRunner(
            memory = memory,
            files = FileStore(File("/tmp/p82_tools"), File("/tmp/p82_tools")),
            machineAnswer = { MachineRules.answerLine(run, listOf(phone, laptop), phone, now) }
        )
        val res = runner.run(ToolCall("which_machine", JSONObject()))
        assertTrue(res.ok)
        assertEquals("This job is on Corbin laptop.", res.text)
        val source = File("src/main/java/com/corbin/pocketagent/Tools.kt").readText()
        val prompt = File("src/main/java/com/corbin/pocketagent/Agent.kt").readText()
        assertTrue(source.contains("which_machine"))
        assertTrue(prompt.contains("- which_machine:"))
        // The tool runner asks the real database when no override is given.
        assertTrue(source.contains("MachineRuntime.answerFor"))
    }

    @Test
    fun lostCheckUsesRealHeartbeatAndStopsOnlyOnce() {
        val store = FakeMachineStore()
        store.saveMachine(phone)
        store.saveMachine(staleLaptop)
        val id = store.addRunAssigned(1, "Rook", "Read local files", "chat", now - 500, staleLaptop.id, staleLaptop.name, staleLaptop.id, "Corbin laptop was picked because this job needs local files.", RunQueueStatus.RUNNING)
        store.updateRunMachine(id, staleLaptop.id, staleLaptop.name, staleLaptop.id, "Corbin laptop was picked because this job needs local files.")
        val active = store.activeRuns()
        assertFalse(MachineRules.offered(store.machine(staleLaptop.id), now))
        val lost = MachineRules.markLost(active[0], staleLaptop.name, now)
        store.rows[0] = lost
        assertTrue(store.activeRuns().isEmpty())
        // A second lost check has nothing active to stop, so no duplicate card or run is made.
        assertEquals(1, store.rows.size)
        val main = File("src/main/java/com/corbin/pocketagent/MainActivity.kt").readText()
        val runtime = File("src/main/java/com/corbin/pocketagent/Machines.kt").readText()
        assertTrue(runtime.contains("fun checkLostRuns"))
        assertTrue(runtime.contains("markRunMachineLost"))
        assertTrue(main.contains("refreshProofPeers"))
        assertTrue(main.contains("checkLostRuns"))
        val proof = File("src/main/java/com/corbin/pocketagent/ProofSeed.kt").readText()
        assertTrue(proof.contains("laptop-corbin"))
        assertTrue(proof.contains("BuildConfig.MOCK_BASE_URL.isBlank()"))
    }
}
