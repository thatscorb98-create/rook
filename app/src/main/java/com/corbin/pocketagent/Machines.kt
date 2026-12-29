package com.corbin.pocketagent

import android.content.Context
import org.json.JSONObject
import java.net.HttpURLConnection
import java.net.URL
import java.text.SimpleDateFormat
import java.util.Date
import java.util.Locale
import java.util.UUID

/**
 * Piece 82: pick the machine that runs the job. Shared plain rules with desktop.
 * Machines appear only from a real heartbeat record. A stale machine is shown but never offered.
 */
data class Machine(
    val id: String,
    val name: String,
    val platform: String,
    val appVersion: String = "",
    val lastSeen: Long = 0L,
    val canLong: Boolean = false,
    val updatedAt: Long = 0L,
    val deleted: Boolean = false,
    val nameUpdatedAt: Long = 0L
)

data class MachinePick(
    val ok: Boolean,
    val machineId: String = "",
    val name: String = "",
    val reason: String = "",
    val error: String = ""
)

object MachineRules {
    const val STALE_MS = 120_000L
    const val PLATFORM_PHONE = "phone"
    const val PLATFORM_DESKTOP = "desktop"
    const val DEFAULT_PHONE_NAME = "This phone"
    const val DEFAULT_DESKTOP_NAME = "This laptop"
    const val CHOICE_AUTO = "auto"
    const val CHOICE_THIS = "this"
    const val ABL_OFF = "Machines are off in Abliterated mode."
    const val SECRETS_LINE = "Passwords and keys never leave the machine where they were entered. The machine list never keeps or exports any secret."
    const val NO_MACHINE_LINE = "No machine is reachable now."
    const val LOST_SUFFIX = "went away during this job. Nothing is running on either machine now."
    const val RETRY_HERE = "Retry here"
    const val RETRY_THERE = "Retry there"

    fun normalize(m: Machine, now: Long = System.currentTimeMillis()): Machine {
        val id = m.id.trim()
        val name = m.name.trim().take(60)
        val platform = when (m.platform.trim().lowercase(Locale.US)) {
            PLATFORM_DESKTOP, "windows", "windows laptop", "laptop" -> PLATFORM_DESKTOP
            else -> PLATFORM_PHONE
        }
        val seen = m.lastSeen.coerceAtLeast(0L)
        return Machine(
            id = id,
            name = name,
            platform = platform,
            appVersion = m.appVersion.trim().take(30),
            lastSeen = seen,
            canLong = m.canLong,
            updatedAt = maxOf(m.updatedAt, 0L, if (seen > 0) seen else 0L, m.nameUpdatedAt),
            deleted = m.deleted,
            nameUpdatedAt = m.nameUpdatedAt.coerceAtLeast(0L)
        )
    }

    fun newLocal(now: Long, appVersion: String, id: String = "phone-local"): Machine =
        normalize(Machine(
            id = id,
            name = DEFAULT_PHONE_NAME,
            platform = PLATFORM_PHONE,
            appVersion = appVersion,
            lastSeen = now,
            canLong = false,
            updatedAt = now
        ), now)

    fun platformLabel(platform: String): String = when (platform.trim().lowercase(Locale.US)) {
        PLATFORM_DESKTOP -> "Windows laptop"
        PLATFORM_PHONE -> "Phone"
        else -> "Machine"
    }

    fun stamp(at: Long): String =
        if (at <= 0L) "never" else SimpleDateFormat("h:mm a", Locale.US).format(Date(at))

    fun reachable(m: Machine?, now: Long): Boolean {
        if (m == null || m.deleted || m.lastSeen <= 0L) return false
        return now - m.lastSeen in 0..STALE_MS
    }

    fun offered(m: Machine?, now: Long): Boolean = m != null && !m.deleted && reachable(m, now)

    fun lastSeenLine(m: Machine, now: Long): String {
        if (m.lastSeen <= 0L) return "last seen never"
        val ago = ((now - m.lastSeen).coerceAtLeast(0L) / 1000L)
        return if (reachable(m, now)) "last seen ${stamp(m.lastSeen)}"
        else "last seen ${stamp(m.lastSeen)}, ${ago}s ago"
    }

    fun statusLine(m: Machine, now: Long): String =
        (if (reachable(m, now)) "Reachable now" else "Not reachable") + " · " + lastSeenLine(m, now)

    fun longLine(m: Machine, now: Long): String =
        if (reachable(m, now) && m.canLong) "Can run a long job now" else "Cannot run a long job right now"

    fun rowLine(m: Machine, now: Long): String =
        buildString {
            append(m.name)
            append(" · ").append(platformLabel(m.platform))
            if (m.appVersion.isNotBlank()) append(" · ").append(m.appVersion)
            append(" · ").append(statusLine(m, now))
            append(" · ").append(longLine(m, now))
        }

    fun visible(list: List<Machine>): List<Machine> =
        list.filter { !it.deleted && it.id.isNotBlank() && it.lastSeen > 0L && it.name.isNotBlank() }
            .map { normalize(it) }
            .sortedWith(compareBy<Machine> { if (it.platform == PLATFORM_PHONE) 0 else 1 }.thenBy { it.name.lowercase(Locale.US) })

    /** A real heartbeat. It keeps a user-set name and only moves lastSeen, version and long-job ability. */
    fun heartbeat(m: Machine, now: Long, appVersion: String = m.appVersion, canLong: Boolean = m.canLong): Machine =
        normalize(m.copy(
            appVersion = appVersion,
            lastSeen = maxOf(now, 0L),
            canLong = canLong,
            updatedAt = maxOf(now, m.updatedAt)
        ), now)

    fun rename(m: Machine, newName: String, now: Long): Machine {
        val clean = newName.trim().replace(Regex("\\s+"), " ").take(60)
        if (clean.isEmpty()) return m
        return normalize(m.copy(name = clean, nameUpdatedAt = now, updatedAt = maxOf(now, m.updatedAt)), now)
    }

    /** Removes the entry only. Keeps a tombstone so a later heartbeat or sync cannot bring it back. */
    fun remove(m: Machine, now: Long): Machine =
        normalize(m.copy(deleted = true, updatedAt = maxOf(now, m.updatedAt), lastSeen = m.lastSeen), now)

    /** Tombstones win forever. Otherwise the newest updatedAt wins, and a custom name stays custom. */
    fun mergeNewest(local: Machine?, remote: Machine, now: Long = System.currentTimeMillis()): Machine {
        val r = normalize(remote, now)
        val l = local?.let { normalize(it, now) }
        if (l == null) return r
        if (l.deleted) return l.copy(updatedAt = maxOf(l.updatedAt, r.updatedAt))
        if (r.deleted) return r.copy(updatedAt = maxOf(l.updatedAt, r.updatedAt))
        val newest = if (r.updatedAt >= l.updatedAt) r else l
        val customName = when {
            l.nameUpdatedAt > 0L && l.nameUpdatedAt >= r.nameUpdatedAt -> l.name to l.nameUpdatedAt
            r.nameUpdatedAt > 0L && r.nameUpdatedAt > l.nameUpdatedAt -> r.name to r.nameUpdatedAt
            else -> (newest.name.ifBlank { l.name }) to 0L
        }
        return normalize(newest.copy(
            name = customName.first,
            nameUpdatedAt = customName.second,
            lastSeen = newest.lastSeen,
            updatedAt = maxOf(l.updatedAt, r.updatedAt)
        ), now)
    }

    fun needsLocalFiles(prompt: String, flag: Boolean = false): Boolean {
        if (flag) return true
        val p = prompt.lowercase(Locale.US)
        return Regex("\\b(local files?|files? on (my |the )?(laptop|computer|pc)|folder|documents|desktop files?|file on my laptop|my files)\\b").containsMatchIn(p)
    }

    fun isLongRun(prompt: String, flag: Boolean = false): Boolean {
        if (flag) return true
        val p = prompt.lowercase(Locale.US)
        return Regex("\\b(long job|long run|takes? a long time|download|crawl|batch|process (all|the)|research|analy[sz]e dataset|dataset|backup|compile|render|whole folder|large file)\\b").containsMatchIn(p)
    }

    fun parseChoice(prompt: String, machines: List<Machine>, currentId: String): String {
        val p = " " + prompt.lowercase(Locale.US).replace(Regex("\\s+"), " ").trim() + " "
        if (Regex(" on (this phone|this device|my phone|the phone) ").containsMatchIn(p) ||
            Regex(" on this laptop ").containsMatchIn(p) || Regex(" on my laptop ").containsMatchIn(p) ||
            Regex(" on the laptop ").containsMatchIn(p) || Regex(" on my computer ").containsMatchIn(p)) {
            val local = machines.firstOrNull { it.id == currentId }
            val wantsLaptop = p.contains("laptop") || p.contains("computer")
            if (local != null && (local.platform == PLATFORM_DESKTOP) == wantsLaptop) return CHOICE_THIS
            val peer = machines.firstOrNull { !it.deleted && (it.platform == PLATFORM_DESKTOP) == wantsLaptop && it.id != currentId }
            if (peer != null) return peer.id
            return if (wantsLaptop) CHOICE_THIS else CHOICE_THIS
        }
        val named = machines.filter { !it.deleted && it.name.isNotBlank() }
            .sortedByDescending { it.name.length }
            .firstOrNull { m ->
                val n = m.name.lowercase(Locale.US)
                n.length >= 3 && Regex("(^| )on " + Regex.escape(n) + "( |$)").containsMatchIn(p)
            }
        if (named != null) return if (named.id == currentId) CHOICE_THIS else named.id
        return CHOICE_AUTO
    }

    fun pick(
        prompt: String,
        machines: List<Machine>,
        currentId: String,
        now: Long,
        choice: String = CHOICE_AUTO,
        needsLocalFiles: Boolean = false,
        longRun: Boolean = false
    ): MachinePick {
        val all = visible(machines)
        val current = all.firstOrNull { it.id == currentId }
            ?: normalize(Machine(currentId, DEFAULT_PHONE_NAME, PLATFORM_PHONE, "", 0L, false, now), now)
        val wanted = choice.trim().lowercase(Locale.US)
        val fileJob = needsLocalFiles(prompt, needsLocalFiles)
        val longJob = isLongRun(prompt, longRun)
        if (wanted.isNotBlank() && wanted != CHOICE_AUTO) {
            val target = if (wanted == CHOICE_THIS || wanted == "here") current
            else all.firstOrNull { it.id.equals(choice.trim(), true) || it.name.equals(choice.trim(), true) || it.id == wanted }
            if (target == null) return MachinePick(false, error = "That machine is not in the list now.")
            if (!reachable(target, now)) return MachinePick(false, machineId = target.id, name = target.name, error = "${target.name} is not reachable now.")
            val why = if (target.id == currentId) "You picked ${target.name}." else "You picked ${target.name}."
            return MachinePick(true, target.id, target.name, why)
        }
        val laptops = all.filter { it.platform == PLATFORM_DESKTOP && reachable(it, now) }
        val longLaptop = laptops.firstOrNull { it.canLong } ?: laptops.firstOrNull()
        if (fileJob) {
            if (longLaptop != null) {
                val why = if (longLaptop.canLong) "${longLaptop.name} was picked because this job needs local files."
                else "${longLaptop.name} was picked because this job needs local files, though it cannot run a long job right now."
                return MachinePick(true, longLaptop.id, longLaptop.name, why)
            }
            if (reachable(current, now)) {
                val why = "${current.name} was picked because this job needs local files, but no laptop is reachable now."
                return MachinePick(true, current.id, current.name, why)
            }
            return MachinePick(false, error = NO_MACHINE_LINE)
        }
        if (longJob) {
            if (longLaptop != null) {
                val why = if (longLaptop.canLong) "${longLaptop.name} was picked because this job may take a long time."
                else "${longLaptop.name} was picked because this job may take a long time, though it cannot run a long job right now."
                return MachinePick(true, longLaptop.id, longLaptop.name, why)
            }
            if (reachable(current, now)) {
                val why = "${current.name} was picked because no laptop that can run a long job is reachable now."
                return MachinePick(true, current.id, current.name, why)
            }
            return MachinePick(false, error = NO_MACHINE_LINE)
        }
        if (reachable(current, now)) return MachinePick(true, current.id, current.name, "${current.name} was picked because this job is quick.")
        val other = all.firstOrNull { reachable(it, now) }
            ?: return MachinePick(false, error = NO_MACHINE_LINE)
        return MachinePick(true, other.id, other.name, "${other.name} was picked because ${current.name} is not reachable now.")
    }

    fun lostLine(name: String): String = "${name.trim().ifBlank { "That machine" }} $LOST_SUFFIX"

    fun markLost(run: RunRecord, machineName: String, now: Long): RunRecord =
        run.copy(
            status = RunQueueStatus.INTERRUPTED,
            result = lostLine(machineName.ifBlank { run.machineName }),
            finishedAt = now,
            away = true,
            machineLost = true
        )

    fun retryOn(run: RunRecord, target: Machine, now: Long, choice: String = if (target.id == run.machineId) run.machineChoice else CHOICE_THIS): RunRecord =
        run.copy(
            status = RunQueueStatus.QUEUED,
            result = "",
            finishedAt = 0L,
            away = false,
            step = 0,
            lastNote = "",
            machineId = target.id,
            machineName = target.name,
            machineChoice = choice,
            machineReason = if (target.id == run.machineId && run.machineReason.isNotBlank()) run.machineReason else "You picked ${target.name}.",
            machineLost = false
        )

    /** One job runs on one machine at once. A lost run is already stopped, so no second live copy can exist. */
    fun canClaim(run: RunRecord, machineId: String, active: List<RunRecord>): Boolean {
        if (active.any { it.id != run.id && it.prompt == run.prompt && it.botId == run.botId && it.machineId == machineId && (it.status == RunQueueStatus.QUEUED || it.status == RunQueueStatus.RUNNING) }) return false
        return run.machineId == machineId && (run.status == RunQueueStatus.QUEUED || run.status == RunQueueStatus.RUNNING) && !run.machineLost
    }

    fun resolveMachine(run: RunRecord, machines: List<Machine>, current: Machine): Machine? {
        val id = run.machineId.trim()
        if (id.isBlank() || id == CHOICE_THIS || id == "this-phone") return current
        return machines.firstOrNull { it.id == id }
    }

    fun machineNameFor(run: RunRecord, machines: List<Machine>, current: Machine): String {
        val m = resolveMachine(run, machines, current)
        return run.machineName.trim().ifBlank { m?.name ?: current.name }
    }

    fun machineLine(run: RunRecord, machines: List<Machine>, current: Machine): String =
        "On " + machineNameFor(run, machines, current)

    fun answerLine(run: RunRecord?, machines: List<Machine>, current: Machine, now: Long): String {
        if (run == null) return "No job has run yet. This device is ${current.name}."
        val m = resolveMachine(run, machines, current)
        val name = machineNameFor(run, machines, current)
        if (run.machineLost) return "That job was on $name, which went away."
        if (run.machineId.isNotBlank() && run.machineId != current.id && m != null && !reachable(m, now)) return "That job is on $name, which is not reachable now."
        return "This job is on $name."
    }

    fun jobKey(botId: Long, prompt: String): String {
        val clean = prompt.trim().lowercase(Locale.US)
        var h = 1125899906842597L
        for (c in clean) h = 31 * h + c.code
        return "${botId}-${java.lang.Long.toHexString(h)}"
    }

    fun toJson(m: Machine): JSONObject = JSONObject().apply {
        put("id", m.id); put("name", m.name); put("platform", m.platform); put("appVersion", m.appVersion)
        put("lastSeen", m.lastSeen); put("canLong", m.canLong); put("updatedAt", m.updatedAt)
        put("deleted", m.deleted); put("nameUpdatedAt", m.nameUpdatedAt)
    }

    fun fromJson(o: JSONObject): Machine? {
        val id = o.optString("id").trim()
        if (id.isEmpty()) return null
        val raw = Machine(
            id = id,
            name = o.optString("name", ""),
            platform = o.optString("platform", PLATFORM_PHONE),
            appVersion = o.optString("appVersion", ""),
            lastSeen = o.optLong("lastSeen", 0L),
            canLong = o.optBoolean("canLong", false),
            updatedAt = o.optLong("updatedAt", 0L),
            deleted = o.optBoolean("deleted", false),
            nameUpdatedAt = o.optLong("nameUpdatedAt", 0L)
        )
        if (raw.deleted && raw.name.isBlank()) return normalize(raw.copy(name = raw.name), raw.updatedAt)
        return normalize(raw)
    }
}

/** Stable local machine id and name stored on this phone only. Never shared as a secret. */
object MachineIdentity {
    private const val PREFS = "rook_machine"
    private const val K_ID = "machine_id"
    private const val K_NAME = "machine_name"

    fun id(context: Context): String {
        val p = context.applicationContext.getSharedPreferences(PREFS, Context.MODE_PRIVATE)
        val cur = p.getString(K_ID, "").orEmpty().trim()
        if (cur.isNotEmpty()) return cur
        val made = "phone-" + UUID.randomUUID().toString().replace("-", "").take(8)
        p.edit().putString(K_ID, made).apply()
        return made
    }

    fun name(context: Context): String =
        context.applicationContext.getSharedPreferences(PREFS, Context.MODE_PRIVATE).getString(K_NAME, "").orEmpty().ifBlank { MachineRules.DEFAULT_PHONE_NAME }

    fun setName(context: Context, name: String) {
        val clean = name.trim().replace(Regex("\\s+"), " ").take(60)
        if (clean.isEmpty()) return
        context.applicationContext.getSharedPreferences(PREFS, Context.MODE_PRIVATE).edit().putString(K_NAME, clean).apply()
    }
}

/** Runtime glue for heartbeat, peer proof records, lost-run checks and the which_machine answer. */
object MachineRuntime {
    fun proofPeersUrl(): String {
        val base = BuildConfig.MOCK_BASE_URL.trim()
        if (base.isEmpty()) return ""
        val root = base.trimEnd('/').removeSuffix("/v1")
        return root + "/peers"
    }

    fun local(context: Context, db: MemoryDb, now: Long = System.currentTimeMillis()): Machine {
        val id = MachineIdentity.id(context)
        val old = db.machine(id)
        val base = old ?: MachineRules.newLocal(now, BuildConfig.VERSION_NAME, id).copy(name = MachineIdentity.name(context))
        val merged = MachineRules.mergeNewest(base, MachineRules.heartbeat(base.copy(name = MachineIdentity.name(context)), now, BuildConfig.VERSION_NAME, false), now)
        // A rename done earlier must survive this heartbeat: keep the custom name and nameUpdatedAt.
        val saved = if (base.nameUpdatedAt > 0L) merged.copy(name = base.name, nameUpdatedAt = base.nameUpdatedAt) else merged
        db.saveMachine(saved)
        return saved
    }

    fun all(context: Context, db: MemoryDb, now: Long = System.currentTimeMillis()): List<Machine> {
        if (ModePrefs.isAbliterated(context)) return emptyList()
        val own = local(context, db, now)
        val rest = MachineRules.visible(db.allMachines())
        return listOf(own) + rest.filter { it.id != own.id }
    }

    fun rename(context: Context, db: MemoryDb, id: String, newName: String, now: Long = System.currentTimeMillis()): Machine? {
        if (ModePrefs.isAbliterated(context)) return null
        val old = db.machine(id) ?: return null
        val next = MachineRules.rename(old, newName, now)
        db.saveMachine(next)
        if (id == MachineIdentity.id(context)) MachineIdentity.setName(context, next.name)
        try { SyncHooks.saved() } catch (e: Exception) { }
        return next
    }

    fun remove(context: Context, db: MemoryDb, id: String, now: Long = System.currentTimeMillis()): Machine? {
        if (ModePrefs.isAbliterated(context)) return null
        val old = db.machine(id) ?: return null
        if (id == MachineIdentity.id(context)) return null // this machine stays as the local entry
        val next = MachineRules.remove(old, now)
        db.saveMachine(next)
        try { SyncHooks.saved() } catch (e: Exception) { }
        return next
    }

    /** Proof builds only: pull real heartbeat records from the local scripted peers. */
    fun refreshProofPeers(db: MemoryDb, now: Long = System.currentTimeMillis()): Boolean {
        val url = proofPeersUrl()
        if (url.isEmpty()) return false
        var changed = false
        try {
            val conn = (URL(url).openConnection() as HttpURLConnection).apply {
                connectTimeout = 2500; readTimeout = 2500; requestMethod = "GET"
            }
            try {
                if (conn.responseCode !in 200..299) return false
                val text = conn.inputStream.bufferedReader().use { it.readText() }
                val root = JSONObject(text)
                val arr = root.optJSONArray("peers") ?: return false
                val currentId = db.machine("")?.id ?: ""
                for (i in 0 until arr.length()) {
                    val o = arr.optJSONObject(i) ?: continue
                    val parsed = MachineRules.fromJson(o) ?: continue
                    if (parsed.id.isBlank() || parsed.lastSeen <= 0L || parsed.name.isBlank()) continue
                    val old = db.machine(parsed.id)
                    if (old != null && old.deleted) continue // removed stays removed
                    val merged = MachineRules.mergeNewest(old, parsed, now)
                    if (old == null || merged != old) { db.saveMachine(merged); changed = true }
                }
            } finally { conn.disconnect() }
            checkLostRuns(db, now)
        } catch (e: Exception) { /* proof heartbeat fetch is best effort */ }
        return changed
    }

    /** If a job's machine has gone stale, stop the job once with the plain lost line. Never starts another copy. */
    fun checkLostRuns(db: MemoryDb, now: Long = System.currentTimeMillis()): List<RunRecord> {
        val out = ArrayList<RunRecord>()
        val active = try { db.activeRuns() } catch (e: Exception) { return out }
        val currentId = try { JobApp.context?.let { MachineIdentity.id(it) } ?: "" } catch (e: Exception) { "" }
        for (run in active) {
            // Piece 83: handoff jobs wait honestly for their target and expire after 30 minutes.
            if (run.handoffId.isNotBlank()) continue
            val id = run.machineId.trim()
            if (id.isBlank() || id == MachineRules.CHOICE_THIS || id == currentId) continue
            val m = db.machine(id)
            if (m == null || m.deleted || !MachineRules.reachable(m, now)) {
                val name = run.machineName.ifBlank { m?.name ?: "That machine" }
                try {
                    db.markRunMachineLost(run.id, MachineRules.lostLine(name), now)
                    db.run(run.id)?.let { out.add(it) }
                    try { SyncHooks.saved() } catch (e: Exception) { }
                } catch (e: Exception) { }
            }
        }
        return out
    }

    fun answerFor(context: Context, db: MemoryDb, now: Long = System.currentTimeMillis()): String {
        if (ModePrefs.isAbliterated(context)) return MachineRules.ABL_OFF
        val current = local(context, db, now)
        val list = all(context, db, now)
        val latest = try { db.runs(1).firstOrNull() } catch (e: Exception) { null }
        return MachineRules.answerLine(latest, list, current, now)
    }
}
