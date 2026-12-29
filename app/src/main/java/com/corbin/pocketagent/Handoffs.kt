package com.corbin.pocketagent

import android.content.Context
import android.util.Log
import org.json.JSONArray
import org.json.JSONObject
import java.util.Collections
import java.util.UUID
import java.util.concurrent.ConcurrentHashMap
import java.util.concurrent.atomic.AtomicBoolean

data class HandoffFile(
    val name: String,
    val path: String,
    val machineId: String,
    val machineName: String
)

/** Piece 83: one real job handed from one machine to another through the existing sync channel. */
data class Handoff(
    val id: String,
    val targetMachineId: String,
    val targetMachineName: String,
    val askerMachineId: String,
    val askerMachineName: String,
    val botId: Long,
    val botName: String,
    val prompt: String,
    val settings: JSONObject,
    val queuedAt: Long,
    val state: String,
    val takenBy: String = "",
    val takenAt: Long = 0L,
    val startedAt: Long = 0L,
    val progress: String = "",
    val progressAt: Long = 0L,
    val result: String = "",
    val files: List<HandoffFile> = emptyList(),
    val cancelRequested: Boolean = false,
    val cancelledBy: String = "",
    val cancelledAt: Long = 0L,
    val missingKey: Boolean = false,
    val updatedAt: Long = 0L,
    val expiresAt: Long = 0L,
    val finishedAt: Long = 0L,
    val sourceRunId: Long = 0L
)

data class HandoffRunView(
    val status: String,
    val note: String,
    val result: String,
    val finishedAt: Long,
    val active: Boolean
)

sealed class HandoffClaim {
    data class Taken(val handoff: Handoff) : HandoffClaim()
    data class NotYours(val handoff: Handoff?) : HandoffClaim()
    data class Failed(val message: String) : HandoffClaim()
}

object HandoffRules {
    const val SYNC_KIND = "handoffs"
    const val LIMIT_MS = 30 * 60 * 1000L
    const val STATE_QUEUED = "queued"
    const val STATE_TAKEN = "taken"
    const val STATE_RUNNING = "running"
    const val STATE_DONE = "done"
    const val STATE_FAILED = "failed"
    const val STATE_EXPIRED = "expired"
    const val STATE_CANCELLED = "cancelled"
    const val RETRY_HERE = "Retry here"
    const val RETRY_THERE = "Retry there"
    const val CANCELLED_LINE = "Cancelled."

    val STATES = setOf(STATE_QUEUED, STATE_TAKEN, STATE_RUNNING, STATE_DONE, STATE_FAILED, STATE_EXPIRED, STATE_CANCELLED)
    val TERMINAL = setOf(STATE_DONE, STATE_FAILED, STATE_EXPIRED, STATE_CANCELLED)

    private val SECRET_PARTS = listOf("key", "token", "secret", "password", "credential", "auth")

    fun newId(askerMachineId: String, now: Long): String =
        "h-${askerMachineId.trim().ifBlank { "device" }}-$now-${UUID.randomUUID().toString().replace("-", "").take(6)}"

    fun normalizeState(raw: String): String {
        val s = raw.trim().lowercase()
        return if (s in STATES) s else STATE_QUEUED
    }

    /** Removes anything that looks like a key, token, password or other secret before a handoff travels. */
    fun sanitizeSettings(raw: JSONObject?): JSONObject {
        val out = JSONObject()
        if (raw == null) return out
        val keys = raw.keys().asSequence().toList().sorted()
        for (k in keys) {
            val low = k.lowercase()
            if (SECRET_PARTS.any { low.contains(it) }) continue
            when (val v = raw.opt(k)) {
                is JSONObject -> out.put(k, sanitizeSettings(v))
                is JSONArray -> out.put(k, sanitizeArray(v))
                null -> Unit
                else -> out.put(k, v)
            }
        }
        return out
    }

    private fun sanitizeArray(arr: JSONArray): JSONArray {
        val out = JSONArray()
        for (i in 0 until arr.length()) {
            when (val v = arr.opt(i)) {
                is JSONObject -> out.put(sanitizeSettings(v))
                is JSONArray -> out.put(sanitizeArray(v))
                null -> Unit
                else -> out.put(v)
            }
        }
        return out
    }

    fun newHandoff(
        id: String,
        prompt: String,
        botId: Long,
        botName: String,
        target: Machine,
        asker: Machine,
        settings: JSONObject,
        now: Long,
        sourceRunId: Long = 0L
    ): Handoff = Handoff(
        id = id.trim().ifBlank { newId(asker.id, now) },
        targetMachineId = target.id.trim(),
        targetMachineName = target.name.trim(),
        askerMachineId = asker.id.trim(),
        askerMachineName = asker.name.trim(),
        botId = botId,
        botName = botName.trim().ifBlank { "Rook" },
        prompt = prompt,
        settings = sanitizeSettings(settings),
        queuedAt = now,
        state = STATE_QUEUED,
        updatedAt = now,
        expiresAt = now + LIMIT_MS,
        sourceRunId = sourceRunId
    )

    fun toJson(h: Handoff): JSONObject = JSONObject().apply {
        put("id", h.id)
        put("targetMachineId", h.targetMachineId)
        put("targetMachineName", h.targetMachineName)
        put("askerMachineId", h.askerMachineId)
        put("askerMachineName", h.askerMachineName)
        put("botId", h.botId)
        put("botName", h.botName)
        put("prompt", h.prompt)
        put("settings", sanitizeSettings(h.settings))
        put("queuedAt", h.queuedAt)
        put("state", normalizeState(h.state))
        put("takenBy", h.takenBy)
        put("takenAt", h.takenAt)
        put("startedAt", h.startedAt)
        put("progress", h.progress)
        put("progressAt", h.progressAt)
        put("result", h.result)
        put("files", JSONArray().apply {
            for (f in h.files) put(JSONObject().apply {
                put("name", f.name); put("path", f.path)
                put("machineId", f.machineId); put("machineName", f.machineName)
            })
        })
        put("cancelRequested", h.cancelRequested)
        put("cancelledBy", h.cancelledBy)
        put("cancelledAt", h.cancelledAt)
        put("missingKey", h.missingKey)
        put("updatedAt", h.updatedAt)
        put("expiresAt", h.expiresAt)
        put("finishedAt", h.finishedAt)
        put("sourceRunId", h.sourceRunId)
    }

    fun fromJson(o: JSONObject): Handoff {
        val queuedAt = o.optLong("queuedAt", 0L)
        val files = ArrayList<HandoffFile>()
        val arr = o.optJSONArray("files") ?: JSONArray()
        for (i in 0 until arr.length()) {
            val f = arr.optJSONObject(i) ?: continue
            val path = f.optString("path").trim()
            val machineId = f.optString("machineId").trim()
            if (path.isEmpty() || machineId.isEmpty()) continue
            files.add(HandoffFile(
                name = f.optString("name").ifBlank { java.io.File(path).name },
                path = path,
                machineId = machineId,
                machineName = f.optString("machineName")
            ))
        }
        val settings = sanitizeSettings(o.optJSONObject("settings") ?: JSONObject())
        val expires = o.optLong("expiresAt", 0L).let { if (it > 0L) it else queuedAt + LIMIT_MS }
        return Handoff(
            id = o.optString("id").trim(),
            targetMachineId = o.optString("targetMachineId").trim(),
            targetMachineName = o.optString("targetMachineName").trim(),
            askerMachineId = o.optString("askerMachineId").trim(),
            askerMachineName = o.optString("askerMachineName").trim(),
            botId = o.optLong("botId", BotRules.ROOK_ID),
            botName = o.optString("botName").ifBlank { "Rook" },
            prompt = o.optString("prompt"),
            settings = settings,
            queuedAt = queuedAt,
            state = normalizeState(o.optString("state", STATE_QUEUED)),
            takenBy = o.optString("takenBy").trim(),
            takenAt = o.optLong("takenAt", 0L),
            startedAt = o.optLong("startedAt", 0L),
            progress = o.optString("progress"),
            progressAt = o.optLong("progressAt", 0L),
            result = o.optString("result"),
            files = files,
            cancelRequested = o.optBoolean("cancelRequested", false),
            cancelledBy = o.optString("cancelledBy").trim(),
            cancelledAt = o.optLong("cancelledAt", 0L),
            missingKey = o.optBoolean("missingKey", false),
            updatedAt = maxOf(o.optLong("updatedAt", 0L), queuedAt),
            expiresAt = expires,
            finishedAt = o.optLong("finishedAt", 0L),
            sourceRunId = o.optLong("sourceRunId", 0L)
        )
    }

    fun toRecord(h: Handoff): SyncRecord = SyncRecord(
        id = h.id,
        updatedAt = maxOf(h.updatedAt, h.queuedAt, 1L),
        deleted = false,
        data = toJson(h)
    )

    fun fromRecord(rec: SyncRecord): Handoff? {
        val h = fromJson(rec.data)
        if (h.id.isNotEmpty() && rec.id.isNotBlank() && h.id != rec.id) return null
        return h
    }

    fun isTerminal(h: Handoff): Boolean = h.state in TERMINAL

    fun claimableFor(h: Handoff, machineId: String, now: Long): Boolean =
        h.targetMachineId == machineId.trim() && h.state == STATE_QUEUED &&
            !h.cancelRequested && now < h.expiresAt && h.id.isNotBlank()

    fun claim(h: Handoff, machineId: String, now: Long): Handoff? {
        if (!claimableFor(h, machineId, now)) return null
        return h.copy(state = STATE_TAKEN, takenBy = machineId.trim(), takenAt = now, updatedAt = now)
    }

    fun expireIfNeeded(h: Handoff, now: Long): Handoff {
        if (h.state != STATE_QUEUED) return h
        if (now < h.expiresAt) return h
        val name = h.targetMachineName.ifBlank { "That machine" }
        return h.copy(
            state = STATE_EXPIRED,
            result = "$name did not take this job in 30 minutes. Retry here or Retry there.",
            updatedAt = now,
            finishedAt = now
        )
    }

    /** Cancelling is real and sticky. A finished job is not changed by a late cancel. */
    fun cancel(h: Handoff, byMachineId: String, now: Long): Handoff {
        if (h.state == STATE_CANCELLED) return h
        if (h.cancelRequested) return h.copy(state = STATE_CANCELLED)
        if (isTerminal(h)) return h
        return h.copy(
            state = STATE_CANCELLED,
            cancelRequested = true,
            cancelledBy = byMachineId.trim(),
            cancelledAt = now,
            result = CANCELLED_LINE,
            progress = "",
            updatedAt = now,
            finishedAt = now
        )
    }

    fun markRunning(h: Handoff, machineId: String, now: Long, note: String = ""): Handoff {
        if (h.cancelRequested || h.state == STATE_CANCELLED) return h
        if (h.takenBy.isNotBlank() && h.takenBy != machineId.trim()) return h
        if (isTerminal(h)) return h
        return h.copy(
            state = STATE_RUNNING,
            takenBy = h.takenBy.ifBlank { machineId.trim() },
            startedAt = if (h.startedAt > 0L) h.startedAt else now,
            progress = oneLine(note, 160),
            progressAt = now,
            updatedAt = now
        )
    }

    fun markProgress(h: Handoff, machineId: String, note: String, now: Long): Handoff {
        if (h.cancelRequested || h.state == STATE_CANCELLED) return h
        if (h.takenBy.isNotBlank() && h.takenBy != machineId.trim()) return h
        if (isTerminal(h)) return h
        val clean = oneLine(note, 160)
        return h.copy(
            state = STATE_RUNNING,
            takenBy = h.takenBy.ifBlank { machineId.trim() },
            startedAt = if (h.startedAt > 0L) h.startedAt else now,
            progress = clean.ifBlank { h.progress },
            progressAt = now,
            updatedAt = now
        )
    }

    fun missingKeyLine(machineName: String): String {
        val name = machineName.trim().ifBlank { "That machine" }
        return "$name does not have the key this job needs. You can run it here instead."
    }

    fun finish(
        h: Handoff,
        machineId: String,
        ok: Boolean,
        result: String,
        files: List<HandoffFile>,
        now: Long,
        missingKey: Boolean = false
    ): Handoff {
        if (h.cancelRequested || h.state == STATE_CANCELLED) return h
        if (isTerminal(h)) return h
        val id = machineId.trim().ifBlank { h.takenBy.ifBlank { h.targetMachineId } }
        // A file is listed only from the machine that made it.
        val realFiles = files.filter { it.machineId == id && it.path.isNotBlank() }
            .distinctBy { it.path }
        val line = if (missingKey) missingKeyLine(h.targetMachineName) else result.trim().ifBlank { "that run finished without an answer." }
        return h.copy(
            state = if (ok && !missingKey) STATE_DONE else STATE_FAILED,
            takenBy = h.takenBy.ifBlank { id },
            result = line,
            files = realFiles,
            missingKey = missingKey,
            updatedAt = now,
            finishedAt = now
        )
    }

    /**
     * Cancel is sticky. Otherwise a terminal state wins over an active state, and the newest
     * updatedAt wins inside the same group. Immutable request fields stay from the original.
     */
    fun mergeNewest(local: Handoff?, remote: Handoff): Handoff {
        if (local == null) return remote
        val l = local
        val r = remote
        if (l.id != r.id) return if (r.updatedAt >= l.updatedAt) r else l
        val cancelled = l.cancelRequested || r.cancelRequested || l.state == STATE_CANCELLED || r.state == STATE_CANCELLED
        if (cancelled) {
            val c = when {
                l.state == STATE_CANCELLED || l.cancelRequested -> l
                else -> r
            }
            val other = if (c === l) r else l
            return l.copy(
                state = STATE_CANCELLED,
                cancelRequested = true,
                cancelledBy = c.cancelledBy.ifBlank { other.cancelledBy },
                cancelledAt = listOf(c.cancelledAt, other.cancelledAt).filter { it > 0L }.minOrNull() ?: maxOf(l.updatedAt, r.updatedAt),
                result = CANCELLED_LINE,
                progress = "",
                progressAt = maxOf(l.progressAt, r.progressAt),
                takenBy = c.takenBy.ifBlank { other.takenBy },
                takenAt = c.takenAt.takeIf { it > 0L } ?: other.takenAt,
                startedAt = c.startedAt.takeIf { it > 0L } ?: other.startedAt,
                updatedAt = maxOf(l.updatedAt, r.updatedAt),
                finishedAt = listOf(l.finishedAt, r.finishedAt, c.cancelledAt, other.cancelledAt).filter { it > 0L }.minOrNull() ?: maxOf(l.updatedAt, r.updatedAt),
                files = emptyList()
            )
        }
        val lTerm = l.state in TERMINAL
        val rTerm = r.state in TERMINAL
        val winner = when {
            lTerm && !rTerm -> l
            rTerm && !lTerm -> r
            rTerm && lTerm -> if (r.updatedAt >= l.updatedAt) r else l
            else -> if (r.updatedAt >= l.updatedAt) r else l
        }
        val loser = if (winner === l) r else l
        val files = if (winner.files.isNotEmpty()) winner.files else if (winner.state == STATE_DONE || winner.missingKey) loser.files else emptyList()
        val result = when {
            winner.result.isNotBlank() -> winner.result
            else -> loser.result
        }
        val state = if (winner.state in TERMINAL) winner.state else winner.state
        return l.copy(
            state = state,
            takenBy = winner.takenBy.ifBlank { loser.takenBy },
            takenAt = winner.takenAt.takeIf { it > 0L } ?: loser.takenAt,
            startedAt = winner.startedAt.takeIf { it > 0L } ?: loser.startedAt,
            progress = if (winner.state in TERMINAL) winner.progress else winner.progress.ifBlank { loser.progress },
            progressAt = maxOf(winner.progressAt, loser.progressAt),
            result = result,
            files = files,
            missingKey = winner.missingKey || (winner.state == STATE_FAILED && loser.missingKey),
            updatedAt = maxOf(l.updatedAt, r.updatedAt),
            finishedAt = maxOf(winner.finishedAt, loser.finishedAt),
            expiresAt = minOf(l.expiresAt, r.expiresAt)
        )
    }

    fun runStatus(h: Handoff): String = when (h.state) {
        STATE_QUEUED -> RunQueueStatus.QUEUED
        STATE_TAKEN, STATE_RUNNING -> RunQueueStatus.RUNNING
        STATE_DONE -> RunQueueStatus.DONE
        STATE_FAILED -> RunQueueStatus.FAILED
        STATE_EXPIRED, STATE_CANCELLED -> RunQueueStatus.INTERRUPTED
        else -> RunQueueStatus.QUEUED
    }

    fun activeLabel(h: Handoff): String = when (h.state) {
        STATE_QUEUED -> "Waiting for ${h.targetMachineName}"
        STATE_TAKEN -> "Taken by ${h.targetMachineName}"
        STATE_RUNNING -> h.progress.ifBlank { "Running on ${h.targetMachineName}" }
        else -> h.state
    }

    fun activeNote(h: Handoff, viewerMachineId: String): String {
        val target = h.targetMachineName.ifBlank { "that machine" }
        val takenFrom = if (h.takenBy == viewerMachineId && h.askerMachineId != h.takenBy && h.askerMachineName.isNotBlank())
            " · Taken from ${h.askerMachineName}" else ""
        return when (h.state) {
            STATE_QUEUED -> "On $target · Queued at ${MachineRules.stamp(h.queuedAt)}"
            STATE_TAKEN -> "On $target$takenFrom · Taken at ${MachineRules.stamp(h.takenAt)}"
            STATE_RUNNING -> "On $target$takenFrom · ${h.progress.ifBlank { "working" }}"
            else -> "On $target"
        }
    }

    fun fileLines(h: Handoff): List<String> =
        h.files.filter { it.path.isNotBlank() && it.machineId.isNotBlank() && it.path != "null" }
            .map { "File on ${it.machineName.ifBlank { h.targetMachineName }}: ${it.path}" }

    fun cardText(h: Handoff): String {
        val base = when (h.state) {
            STATE_DONE -> h.result.trim().ifBlank { "that run finished without an answer." }
            STATE_FAILED -> h.result.trim().ifBlank { "that run failed." }
            STATE_EXPIRED -> h.result.trim().ifBlank { "${h.targetMachineName} did not take this job in 30 minutes. Retry here or Retry there." }
            STATE_CANCELLED -> CANCELLED_LINE
            else -> h.result.trim()
        }
        val lines = fileLines(h)
        return if (lines.isEmpty()) base else base + "\n\n" + lines.joinToString("\n")
    }

    fun retryOffers(h: Handoff): Boolean = h.state == STATE_EXPIRED || (h.state == STATE_FAILED && h.missingKey)

    fun machineLine(h: Handoff, viewerMachineId: String): String {
        val target = h.targetMachineName.ifBlank { "that machine" }
        val takenFrom = if (h.takenBy == viewerMachineId && h.askerMachineId != h.takenBy && h.askerMachineName.isNotBlank())
            " · Taken from ${h.askerMachineName}" else ""
        return "On $target$takenFrom"
    }

    fun retryNote(h: Handoff, targetReachable: Boolean): String = when {
        retryOffers(h) && !targetReachable -> "${h.targetMachineName.ifBlank { "That machine" }} is not reachable now."
        h.state == STATE_EXPIRED -> "Retry here or Retry there on ${h.targetMachineName.ifBlank { "that machine" }}."
        h.missingKey -> "Run it here instead. Keys never travel between machines."
        else -> ""
    }

    fun oneLine(text: String, max: Int = 160): String = RunQueueRules.oneLine(text, max)

    /** What the linked chat card shows for one handoff state on a given device. */
    fun runView(h: Handoff, viewerMachineId: String): HandoffRunView {
        val status = runStatus(h)
        val active = status == RunQueueStatus.QUEUED || status == RunQueueStatus.RUNNING
        return if (active) {
            HandoffRunView(status, activeNote(h, viewerMachineId), "", 0L, true)
        } else {
            HandoffRunView(status, "", cardText(h), h.finishedAt.takeIf { it > 0L } ?: h.updatedAt, false)
        }
    }

    /** Pure mirror of the SQL migration rule for old waiting jobs. */
    fun migrateWaitingRun(run: RunRecord, ownId: String, ownName: String): RunRecord {
        if (run.status != RunQueueStatus.QUEUED || run.handoffId.isNotBlank()) return run
        val mid = run.machineId.trim()
        if (mid.isEmpty() || mid == "this" || mid == ownId) return run
        return run.copy(
            machineId = ownId,
            machineName = ownName,
            machineChoice = MachineRules.CHOICE_THIS,
            machineReason = "This job was waiting on another machine. It will run here now.",
            machineLost = false
        )
    }
}

/** CAS read/publish over the existing encrypted handoffs sync file. */
class HandoffSyncTransport(
    private val remote: SyncRemote,
    private val key: String,
    private val clock: () -> Long = { System.currentTimeMillis() },
    private val onLocalRecord: ((SyncRecord) -> Unit)? = null
) {
    private data class Snapshot(val records: MutableMap<String, SyncRecord>, val sha: String?)

    private fun readRemote(): RemoteResult<Snapshot> {
        val ensured = remote.ensureRepo()
        if (ensured is RemoteResult.Failed) return RemoteResult.Failed(ensured.message)
        if (ensured is RemoteResult.Conflict) return RemoteResult.Failed(ensured.message)
        val got = remote.getFile(SyncRules.remotePath(HandoffRules.SYNC_KIND))
        if (got is RemoteResult.Failed) return RemoteResult.Failed(got.message)
        if (got is RemoteResult.Conflict) return RemoteResult.Failed(got.message)
        val file = (got as RemoteResult.Ok).value ?: return RemoteResult.Ok(Snapshot(LinkedHashMap(), null))
        return try {
            val plain = SyncCrypto.decrypt(file.plain, key)
            val recs = SyncJson.parseRecords(HandoffRules.SYNC_KIND, plain)
            val map = LinkedHashMap<String, SyncRecord>()
            for (r in recs) map[r.id] = r
            RemoteResult.Ok(Snapshot(map, file.sha))
        } catch (e: Exception) {
            RemoteResult.Failed("The handoff sync file could not be read.")
        }
    }

    private fun writeRemote(snap: Snapshot): RemoteResult<Unit> {
        val plain = SyncJson.canonicalRecords(HandoffRules.SYNC_KIND, snap.records.values)
        val enc = SyncCrypto.encrypt(plain, key)
        return remote.putFile(SyncRules.remotePath(HandoffRules.SYNC_KIND), enc, snap.sha, "Rook sync: handoffs")
    }

    /**
     * Takes an item only if the shared encrypted queue still says queued for this machine.
     * The write carries the old file sha, so two devices racing produce exactly one taker.
     */
    fun claim(id: String, machineId: String, now: Long = clock()): HandoffClaim {
        var lastConflict = ""
        repeat(SyncRules.MAX_PUSH_TRIES) {
            when (val read = readRemote()) {
                is RemoteResult.Failed -> return HandoffClaim.Failed(read.message)
                is RemoteResult.Conflict -> return HandoffClaim.Failed(read.message)
                is RemoteResult.Ok -> {
                    val snap = read.value
                    val rec = snap.records[id] ?: return HandoffClaim.NotYours(null)
                    val h = HandoffRules.fromRecord(rec) ?: return HandoffClaim.NotYours(null)
                    if (h.targetMachineId != machineId.trim()) return HandoffClaim.NotYours(h)
                    if (h.state != HandoffRules.STATE_QUEUED || h.cancelRequested) return HandoffClaim.NotYours(h)
                    val expired = HandoffRules.expireIfNeeded(h, now)
                    if (expired.state == HandoffRules.STATE_EXPIRED) return HandoffClaim.NotYours(expired)
                    val claimed = HandoffRules.claim(h, machineId, now) ?: return HandoffClaim.NotYours(h)
                    val newRec = HandoffRules.toRecord(claimed)
                    snap.records[id] = newRec
                    when (val put = writeRemote(snap)) {
                        is RemoteResult.Ok -> {
                            onLocalRecord?.invoke(newRec)
                            return HandoffClaim.Taken(claimed)
                        }
                        is RemoteResult.Conflict -> lastConflict = put.message
                        is RemoteResult.Failed -> return HandoffClaim.Failed(put.message)
                    }
                }
            }
        }
        return HandoffClaim.Failed("Handoff claim conflicted: $lastConflict")
    }

    /** Merges one handoff into the shared queue and writes it with the current sha. Returns the stored merged record. */
    fun publish(h: Handoff): Handoff? {
        var lastConflict = ""
        repeat(SyncRules.MAX_PUSH_TRIES) {
            when (val read = readRemote()) {
                is RemoteResult.Failed -> return null
                is RemoteResult.Conflict -> return null
                is RemoteResult.Ok -> {
                    val snap = read.value
                    val existing = snap.records[h.id]?.let { HandoffRules.fromRecord(it) }
                    val merged = HandoffRules.mergeNewest(existing, h)
                    val rec = HandoffRules.toRecord(merged)
                    snap.records[h.id] = rec
                    when (val put = writeRemote(snap)) {
                        is RemoteResult.Ok -> {
                            onLocalRecord?.invoke(rec)
                            return merged
                        }
                        is RemoteResult.Conflict -> lastConflict = put.message
                        is RemoteResult.Failed -> return null
                    }
                }
            }
        }
        return null
    }
}

object HandoffRuntime {
    const val TAG = "RookHandoff"
    private val pollBusy = AtomicBoolean(false)
    @Volatile private var lastRemotePoll = 0L
    private val claimedLocal = Collections.newSetFromMap(ConcurrentHashMap<String, Boolean>())

    fun logState(h: Handoff, at: Long = System.currentTimeMillis()) {
        try {
            Log.i(TAG, "HANDOFF state id=${h.id} state=${h.state} at=$at machine=${h.targetMachineName}")
        } catch (e: Exception) { }
    }

    fun createHandoffRun(
        context: Context,
        db: MemoryDb,
        botId: Long,
        botName: String,
        prompt: String,
        choice: String,
        reason: String,
        baseSettings: JSONObject,
        target: Machine,
        asker: Machine,
        now: Long = System.currentTimeMillis(),
        source: String = "chat"
    ): Long {
        val id = HandoffRules.newId(asker.id, now)
        val settings = HandoffRules.sanitizeSettings(JSONObject(baseSettings.toString())).apply {
            put("source", source)
            put("botId", botId)
            put("botName", botName)
            put("machineChoice", choice)
            put("machineReason", reason)
        }
        val h = HandoffRules.newHandoff(id, prompt, botId, botName, target, asker, settings, now)
        val runId = db.addRunHandoff(botId, botName, prompt, source, now, target.id, target.name, choice, reason, h.id, RunQueueStatus.QUEUED)
        val saved = h.copy(sourceRunId = runId)
        db.saveHandoff(saved)
        logState(saved, now)
        SyncManager.submitHandoff(saved)
        return runId
    }

    fun publishAsync(context: Context, db: MemoryDb, h: Handoff) {
        db.saveHandoff(h)
        logState(h)
        SyncManager.submitHandoff(h)
    }

    /** Saves and publishes one update on a background thread, logging a real state change. */
    fun publishUpdateBlocking(db: MemoryDb, h: Handoff, now: Long = System.currentTimeMillis()): Handoff {
        val before = try { db.handoff(h.id) } catch (e: Exception) { null }
        db.saveHandoff(h)
        var final = h
        val merged = try { SyncManager.publishHandoffBlocking(h) } catch (e: Exception) { null }
        if (merged != null) {
            final = merged
            if (merged != h) db.saveHandoff(merged)
        }
        if (before == null || before.state != final.state) logState(final, now)
        applyToRun(db, final)
        return final
    }

    fun applyToRun(db: MemoryDb, h: Handoff, viewerMachineId: String = "") {
        val run = try { db.runByHandoff(h.id) } catch (e: Exception) { null } ?: return
        val view = HandoffRules.runView(h, viewerMachineId)
        // Only touch the row when its handoff view changed; otherwise a delivered card would come back on every poll.
        if (run.status == view.status && run.lastNote == view.note && run.result == view.result && run.finishedAt == view.finishedAt) return
        db.updateRunFromHandoff(run.id, view.status, view.note, view.result, view.finishedAt)
    }

    fun applySaved(context: Context, db: MemoryDb, now: Long = System.currentTimeMillis()) {
        try {
            val current = MachineRuntime.local(context, db, now)
            for (h in db.allHandoffs()) {
                val expired = HandoffRules.expireIfNeeded(h, now)
                val use = if (expired != h) {
                    publishUpdateBlocking(db, expired, now)
                } else h
                applyToRun(db, use, current.id)
            }
        } catch (e: Exception) { }
    }

    private fun handleClaimed(context: Context, db: MemoryDb, h: Handoff, local: Machine, now: Long) {
        val before = try { db.handoff(h.id)?.state } catch (e: Exception) { null }
        db.saveHandoff(h)
        if (before != h.state) logState(h, now)
        var runId = try { db.runByHandoff(h.id)?.id } catch (e: Exception) { null } ?: 0L
        if (runId <= 0L) {
            runId = db.addRunHandoff(
                h.botId, h.botName, h.prompt, "handoff", h.queuedAt,
                local.id, local.name, local.id, "Taken from ${h.askerMachineName}.",
                h.id, RunQueueStatus.RUNNING
            )
        }
        applyToRun(db, h, local.id)
        RunWorker.enqueue(context, runId)
    }

    /** One quiet foreground/background pass: pull, expire, apply to cards and claim what is for this device. */
    fun pollBlocking(context: Context, db: MemoryDb, now: Long = System.currentTimeMillis()) {
        if (ModePrefs.isAbliterated(context)) return
        if (!pollBusy.compareAndSet(false, true)) return
        try {
            val proof = BuildConfig.MOCK_BASE_URL.isNotBlank()
            val interval = if (proof) 1200L else 5000L
            if (!GitHubSession.token().isNullOrBlank() && (now - lastRemotePoll >= interval || lastRemotePoll == 0L)) {
                lastRemotePoll = now
                try { SyncManager.pullBlocking() } catch (e: Exception) { }
            }
            val local = MachineRuntime.local(context, db, now)
            val list = try { db.allHandoffs() } catch (e: Exception) { emptyList() }
            for (raw in list) {
                var h = raw
                val expired = HandoffRules.expireIfNeeded(h, now)
                if (expired != h) {
                    h = publishUpdateBlocking(db, expired, now)
                } else {
                    applyToRun(db, h, local.id)
                }
                if (HandoffRules.claimableFor(h, local.id, now)) {
                    if (!claimedLocal.add(h.id)) continue
                    try {
                        when (val res = SyncManager.claimHandoffBlocking(h.id, local.id, now)) {
                            is HandoffClaim.Taken -> handleClaimed(context, db, res.handoff, local, now)
                            is HandoffClaim.NotYours -> {
                                val other = res.handoff
                                if (other != null && other != h) {
                                    val before = h.state
                                    db.saveHandoff(other)
                                    if (before != other.state) logState(other, now)
                                    applyToRun(db, other, local.id)
                                }
                            }
                            is HandoffClaim.Failed -> Unit
                        }
                    } finally {
                        claimedLocal.remove(h.id)
                    }
                } else if (h.takenBy == local.id && (h.state == HandoffRules.STATE_TAKEN || h.state == HandoffRules.STATE_RUNNING) && !h.cancelRequested) {
                    // Resume a claimed runner row after a process restart, never create a second copy.
                    val r = try { db.runByHandoff(h.id) } catch (e: Exception) { null }
                    if (r != null && (r.status == RunQueueStatus.QUEUED || r.status == RunQueueStatus.RUNNING) && !RunWorkerGuard.isActive(r.id)) {
                        RunWorker.enqueue(context, r.id)
                    }
                }
            }
        } catch (e: Exception) {
            Log.i(TAG, "HANDOFF poll failed: ${e.message}")
        } finally {
            pollBusy.set(false)
        }
    }

    fun cancel(context: Context, db: MemoryDb, handoffId: String, byMachineId: String, now: Long = System.currentTimeMillis()) {
        val h = try { db.handoff(handoffId) } catch (e: Exception) { null } ?: return
        val before = h.state
        val cancelled = HandoffRules.cancel(h, byMachineId, now)
        if (cancelled == h) return
        db.saveHandoff(cancelled)
        if (before != cancelled.state) logState(cancelled, now)
        applyToRun(db, cancelled)
        Thread {
            try {
                val merged = SyncManager.publishHandoffBlocking(cancelled)
                if (merged != null) {
                    val cur = try { db.handoff(handoffId) } catch (e: Exception) { null }
                    if (merged != cancelled) {
                        db.saveHandoff(merged)
                        if (cur == null || cur.state != merged.state) logState(merged, now)
                        applyToRun(db, merged)
                    }
                } else {
                    SyncManager.submitHandoff(cancelled)
                }
            } catch (e: Exception) { }
        }.start()
    }

    fun cancelAsync(context: Context, db: MemoryDb, handoffId: String, byMachineId: String) {
        Thread { cancel(context, db, handoffId, byMachineId) }.start()
    }
}
