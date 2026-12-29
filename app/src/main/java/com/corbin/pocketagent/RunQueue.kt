package com.corbin.pocketagent

import android.app.Notification
import android.app.NotificationChannel
import android.app.NotificationManager
import android.app.PendingIntent
import android.content.Context
import android.content.Intent
import android.content.pm.ServiceInfo
import android.os.Build
import android.util.Log
import androidx.core.app.NotificationCompat
import androidx.work.CoroutineWorker
import androidx.work.ExistingWorkPolicy
import androidx.work.ForegroundInfo
import androidx.work.OneTimeWorkRequestBuilder
import androidx.work.WorkManager
import androidx.work.WorkerParameters
import androidx.work.workDataOf
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.SupervisorJob
import kotlinx.coroutines.launch
import kotlinx.coroutines.withContext
import java.io.File
import java.util.concurrent.atomic.AtomicBoolean

/** Piece 62: one durable run row. Plain fields only; no tool names or paths ever go into chat lines. */
data class RunRecord(
    val id: Long,
    val botId: Long,
    val botName: String,
    val prompt: String,
    val startedAt: Long,
    val step: Int,
    val lastNote: String,
    val status: String,
    val result: String,
    val finishedAt: Long,
    val notified: Boolean,
    val delivered: Boolean,
    val away: Boolean,
    val source: String,
    val actionLog: String = "",
    val kind: String = "run",
    val videoJson: String = "",
    val machineId: String = "",
    val machineName: String = "",
    val machineChoice: String = "auto",
    val machineReason: String = "",
    val machineLost: Boolean = false,
    val handoffId: String = ""
)

interface VideoRunStore {
    fun addVideoRun(botId: Long, botName: String, prompt: String, source: String, startedAt: Long, status: String, videoJson: String): Long
    fun activeVideoRuns(): List<RunRecord>
    fun videoRuns(limit: Int = 20): List<RunRecord>
}

interface RunQueueStore {
    fun addRun(botId: Long, botName: String, prompt: String, source: String, startedAt: Long): Long
    fun run(id: Long): RunRecord?
    fun activeRuns(): List<RunRecord>
    fun runs(limit: Int = 50): List<RunRecord>
    fun findActiveRun(botId: Long, prompt: String): RunRecord?
    fun updateRunProgress(id: Long, step: Int, lastNote: String)
    fun finishRun(id: Long, status: String, result: String, finishedAt: Long, away: Boolean)
    fun setRunActionLog(id: Long, log: String) {}
    fun markRunNotified(id: Long)
    fun markRunDelivered(id: Long)
    fun clearRuns()
    fun saveMachine(m: Machine) {}
    fun machine(id: String): Machine? = null
    fun allMachines(): List<Machine> = emptyList()
    fun updateRunMachine(id: Long, machineId: String, machineName: String, machineChoice: String, machineReason: String) {}
    fun markRunMachineLost(id: Long, result: String, finishedAt: Long) { finishRun(id, RunQueueStatus.INTERRUPTED, result, finishedAt, true) }
    fun addRunAssigned(botId: Long, botName: String, prompt: String, source: String, startedAt: Long, machineId: String, machineName: String, machineChoice: String, machineReason: String, status: String = RunQueueStatus.QUEUED): Long = addRun(botId, botName, prompt, source, startedAt)
    fun restartRun(id: Long, machineId: String, machineName: String, machineChoice: String, machineReason: String, at: Long) { updateRunMachine(id, machineId, machineName, machineChoice, machineReason) }
}

object RunQueueStatus {
    const val QUEUED = "queued"
    const val RUNNING = "running"
    const val DONE = "done"
    const val NEEDS_YOU = "needs_you"
    const val FAILED = "failed"
    const val INTERRUPTED = "interrupted"
}

/** Shared plain wording for phone and desktop. Same words on both, person voice, no tool names. */
object RunQueueRules {
    const val RUNNING_LINE = "running in the background"
    const val PHONE_STOPPED = "that run stopped when the app closed, tap to run it again"
    const val DESKTOP_STOPPED = "that run stopped when Rook closed, tap to run it again"
    const val PHONE_KEPT_GOING = "I kept going while your phone slept. Here's where I got to:"
    const val DESKTOP_KEPT_GOING = "I kept going while Rook stayed in the tray. Here's where I got to:"
    const val RETRY_LABEL = "Run it again"

    fun stoppedLine(desktop: Boolean): String = if (desktop) DESKTOP_STOPPED else PHONE_STOPPED
    fun keptGoingLine(desktop: Boolean): String = if (desktop) DESKTOP_KEPT_GOING else PHONE_KEPT_GOING

    /** Done, needs you or failed, from the real result line. */
    fun statusForResult(text: String): String {
        val t = text.trim()
        val low = t.lowercase()
        return when {
            low.startsWith("error:") || low.startsWith("run failed") || low.startsWith("failed:") -> RunQueueStatus.FAILED
            Regex("\\bneeds? you\\b").containsMatchIn(low) || Regex("\\bneeds? your approval\\b").containsMatchIn(low) || low.contains("waiting on you") || low.contains("waiting for your approval") -> RunQueueStatus.NEEDS_YOU
            else -> RunQueueStatus.DONE
        }
    }

    fun statusLabel(status: String, desktop: Boolean = false): String = when (status) {
        RunQueueStatus.QUEUED, RunQueueStatus.RUNNING -> RUNNING_LINE
        RunQueueStatus.DONE -> "done"
        RunQueueStatus.NEEDS_YOU -> "needs you"
        RunQueueStatus.FAILED -> "failed"
        RunQueueStatus.INTERRUPTED -> "interrupted"
        else -> status
    }

    /** The small honest status line on the Bots page and job list. */
    fun rowLine(run: RunRecord, desktop: Boolean = false): String = when (run.status) {
        RunQueueStatus.QUEUED, RunQueueStatus.RUNNING -> RUNNING_LINE
        RunQueueStatus.INTERRUPTED -> run.result.ifBlank { stoppedLine(desktop) }
        RunQueueStatus.DONE -> "done: " + oneLine(run.result, 120)
        RunQueueStatus.NEEDS_YOU -> "needs you: " + oneLine(run.result, 120)
        RunQueueStatus.FAILED -> "failed: " + oneLine(run.result, 120)
        else -> run.status
    }

    fun notificationTitle(status: String): String = when (status) {
        RunQueueStatus.DONE -> "Rook: done"
        RunQueueStatus.NEEDS_YOU -> "Rook: needs you"
        RunQueueStatus.FAILED -> "Rook: failed"
        else -> "Rook: done"
    }

    /** One real result line for a notification body. */
    fun notificationLine(text: String): String = oneLine(text, 180)

    fun chatCardText(run: RunRecord, desktop: Boolean = false): String {
        if (run.status == RunQueueStatus.INTERRUPTED) return run.result.ifBlank { stoppedLine(desktop) }
        val raw = run.result.trim().ifBlank { "that run finished without an answer." }
        return if (run.away) keptGoingLine(desktop) + "\n\n" + raw else raw
    }

    fun oneLine(text: String, max: Int = 160): String {
        val clean = text.replace(Regex("\\s+"), " ").trim()
        if (clean.length <= max) return clean
        val cut = clean.take(max)
        val end = cut.lastIndexOfAny(charArrayOf('.', '!', '?', ' ')).let { if (it > max / 2) it else max }
        return cut.take(end).trimEnd().trimEnd('.', ',', ';', ':') + "…"
    }

    /** A row from a previous process cannot still be running. Queued rows resume; running rows stop cleanly. */
    fun recover(store: RunQueueStore, now: Long, enqueue: (RunRecord) -> Unit): List<RunRecord> {
        val changed = ArrayList<RunRecord>()
        for (r in store.activeRuns()) {
            if (r.source == "proof-laptop") continue
            // Piece 83: handoff rows are driven by the handoff poller, never started locally by recovery.
            if (r.handoffId.isNotBlank()) continue
            if (RunWorkerGuard.isActive(r.id)) continue
            if (r.status == RunQueueStatus.QUEUED) {
                enqueue(r)
            } else {
                store.finishRun(r.id, RunQueueStatus.INTERRUPTED, PHONE_STOPPED, now, true)
                store.run(r.id)?.let { changed.add(it) }
            }
        }
        return changed
    }
}

/** Process-level guard so one run never starts twice inside the same process. */
object RunWorkerGuard {
    private val active = java.util.Collections.newSetFromMap(java.util.concurrent.ConcurrentHashMap<String, Boolean>())
    fun enter(id: Long): Boolean = active.add(id.toString())
    fun leave(id: Long) { active.remove(id.toString()) }
    fun isActive(id: Long): Boolean = active.contains(id.toString())
}

/** Durable WorkManager path for long and team runs. Foreground, unique work, resumable after a restart. */
class RunWorker(appContext: Context, params: WorkerParameters) : CoroutineWorker(appContext, params) {
    override suspend fun doWork(): Result = withContext(Dispatchers.IO) {
        JobApp.context = applicationContext
        val id = inputData.getLong("run_id", -1L)
        val db = MemoryDb(applicationContext)
        val run = db.run(id) ?: return@withContext Result.success()
        val handoffId = run.handoffId
        val handoffMachineId = run.machineId.ifBlank { MachineIdentity.id(applicationContext) }
        val handoffMachineName = run.machineName.ifBlank { MachineIdentity.name(applicationContext) }
        WebActionJournal.clear()
        if (ModePrefs.isAbliterated(applicationContext)) return@withContext Result.success()
        if (run.status == RunQueueStatus.DONE || run.status == RunQueueStatus.NEEDS_YOU ||
            run.status == RunQueueStatus.FAILED || run.status == RunQueueStatus.INTERRUPTED) {
            return@withContext Result.success()
        }
        if (!RunWorkerGuard.enter(id)) return@withContext Result.success()
        var finished = false
        try {
            if (handoffId.isNotBlank()) {
                val h0 = db.handoff(handoffId)
                if (h0 != null && (h0.cancelRequested || h0.state == HandoffRules.STATE_CANCELLED)) {
                    db.finishRun(run.id, RunQueueStatus.INTERRUPTED, HandoffRules.CANCELLED_LINE, System.currentTimeMillis(), true)
                    finished = true
                    return@withContext Result.success()
                }
            }
            val bot = db.bot(run.botId) ?: Bot(run.botId, run.botName.ifBlank { "Rook" }, "", "blue")
            if (bot.paused || db.isBotPaused(bot.id)) {
                finish(db, run, RunQueueStatus.FAILED, "that run did not start because this bot is paused.", false)
                finished = true
                return@withContext Result.success()
            }
            if (bot.archived) {
                finish(db, run, RunQueueStatus.FAILED, "that run did not start because this bot is archived.", false)
                finished = true
                return@withContext Result.success()
            }
            try { setForeground(foregroundInfo(run)) } catch (e: Exception) {
                Log.i(TAG, "RUN FOREGROUND unavailable: ${e.message}")
            }
            db.updateRunProgress(run.id, 1, RunQueueRules.RUNNING_LINE)
            val policy = BotModelAllowlist.resolve(BuiltInKeys.normalEndpoints(), bot, false)
            if (policy.stopped.isNotBlank()) {
                finish(db, run, RunQueueStatus.FAILED, policy.stopped, false)
                finished = true
                return@withContext Result.success()
            }
            val endpoints = policy.endpoints
            if (endpoints.isEmpty()) {
                val miss = handoffId.isNotBlank()
                val line = if (miss) HandoffRules.missingKeyLine(handoffMachineName) else "that run could not start because no model was ready."
                finish(db, run, RunQueueStatus.FAILED, line, false, missingKey = miss)
                finished = true
                return@withContext Result.success()
            }
            if (handoffId.isNotBlank()) {
                val cur = db.handoff(handoffId)
                if (cur != null) {
                    if (cur.cancelRequested || cur.state == HandoffRules.STATE_CANCELLED) {
                        db.finishRun(run.id, RunQueueStatus.INTERRUPTED, HandoffRules.CANCELLED_LINE, System.currentTimeMillis(), true)
                        finished = true
                        return@withContext Result.success()
                    }
                    val running = HandoffRules.markRunning(cur, handoffMachineId, System.currentTimeMillis(), RunQueueRules.RUNNING_LINE)
                    val saved = HandoffRuntime.publishUpdateBlocking(db, running)
                    if (saved.cancelRequested || saved.state == HandoffRules.STATE_CANCELLED) {
                        db.finishRun(run.id, RunQueueStatus.INTERRUPTED, HandoffRules.CANCELLED_LINE, System.currentTimeMillis(), true)
                        finished = true
                        return@withContext Result.success()
                    }
                }
            }
            val handoffFiles = java.util.Collections.synchronizedList(mutableListOf<HandoffFile>())
            val recordMadeFile: (File) -> Unit = { f ->
                if (handoffId.isNotBlank()) {
                    val mf = HandoffFile(f.name, f.absolutePath, handoffMachineId, handoffMachineName)
                    synchronized(handoffFiles) { if (handoffFiles.none { it.path == mf.path }) handoffFiles.add(mf) }
                }
            }
            val checkHandoffCancel: () -> Unit = {
                if (handoffId.isNotBlank()) {
                    val cur = try { db.handoff(handoffId) } catch (e: Exception) { null }
                    if (cur != null && (cur.cancelRequested || cur.state == HandoffRules.STATE_CANCELLED)) throw RuntimeException("HANDOFF_CANCELLED")
                }
            }
            val noteHandoffProgress: (String) -> Unit = { note ->
                if (handoffId.isNotBlank()) {
                    val cur = try { db.handoff(handoffId) } catch (e: Exception) { null }
                    if (cur != null) {
                        if (cur.cancelRequested || cur.state == HandoffRules.STATE_CANCELLED) throw RuntimeException("HANDOFF_CANCELLED")
                        val next = HandoffRules.markProgress(cur, handoffMachineId, note, System.currentTimeMillis())
                        val saved = HandoffRuntime.publishUpdateBlocking(db, next)
                        if (saved.cancelRequested || saved.state == HandoffRules.STATE_CANCELLED) throw RuntimeException("HANDOFF_CANCELLED")
                    }
                }
            }
            val overrideOn = endpoints.firstOrNull()?.botOverride == true
            val docsDir = applicationContext.getExternalFilesDir(android.os.Environment.DIRECTORY_DOCUMENTS)
                ?: File(applicationContext.filesDir, "documents")
            val files = FileStore(docsDir, File(applicationContext.cacheDir, "incognito_files")) { false }
            val memory = MemoryService(db, incognito = { false }, botId = bot.id)
            val draftSession = try { db.ensureLatestSessionForBot(bot.id, System.currentTimeMillis()) } catch (e: Exception) { 0L }
            val draftSink: (DraftCard) -> Unit = { card ->
                try {
                    val saved = card.copy(botId = bot.id, sessionId = if (card.sessionId > 0L) card.sessionId else draftSession)
                    db.saveDraftCard(saved)
                    SyncHooks.saved()
                } catch (e: Exception) { }
            }
            val scope = CoroutineScope(SupervisorJob() + Dispatchers.IO)
            var team: AgentTeam? = null
            val runHelper: suspend (String, String, Int) -> String = { name, brief, depth ->
                val helperTools = ToolRunner(
                    memory = memory,
                    files = files,
                    web = BackgroundWeb(),
                    agentName = name,
                    depth = depth,
                    chatLabel = "Background helper",
                    background = true,
                    jobs = object : JobOps {
                        override suspend fun schedule(whenText: String, what: String): String =
                            "Error: a background helper cannot schedule another job."
                    },
                    onDraftCard = draftSink,
                    draftSessionId = draftSession,
                    onFileMade = recordMadeFile
                )
                val helperHistory = listOf(ChatMessage("user", brief))
                val helperOut = Agent(ModelClient()).run(
                    endpoints = endpoints,
                    maxSteps = 8,
                    history = helperHistory,
                    tools = helperTools,
                    system = AgentPrompt.helperPrompt(name, brief, depth, memory.promptBlock(brief)),
                    purpose = "Background helper",
                    onStepStart = { label -> team?.notePartial(name, label) },
                    onStepEnd = { _, _, snippet -> if (snippet.isNotBlank()) team?.notePartial(name, snippet) }
                )
                helperOut.trim()
            }
            val newTeam = AgentTeam(
                scope = scope,
                memory = memory,
                isNormal = true,
                stepCap = 8,
                timeCapMs = 90_000L,
                runHelper = runHelper,
                onStart = { name, _ -> db.updateRunProgress(run.id, run.step.coerceAtLeast(1), "helper $name started") },
                onDone = { name, ok, _ -> db.updateRunProgress(run.id, run.step.coerceAtLeast(1), "helper $name ${if (ok) "finished" else "stopped"}") }
            )
            team = newTeam
            var step = 1
            val usedSkills = mutableListOf<String>()
            // User chat turns run in this durable worker while the app is open; only scheduled/background
            // jobs keep the scheduled-job tool block. Chat turns must show approval cards as usual.
            val chatTurn = run.source == "chat"
            val tools = ToolRunner(
                memory = memory,
                files = files,
                web = BackgroundWeb(),
                team = newTeam,
                agentName = "main",
                depth = 0,
                chatLabel = "Background run",
                background = !chatTurn,
                jobs = object : JobOps {
                    override suspend fun schedule(whenText: String, what: String): String =
                        "Error: cannot schedule another job from a background run."
                },
                videoStart = { prompt, secs, source ->
                    val out = try {
                        VideoService(VideoSettingsStore(db), db, files, mode = { Mode.NORMAL }).start(prompt, secs, source, bot.id, bot.name)
                    } catch (e: Exception) { VideoStartResult(false, "error", "Error: " + (e.message ?: "the video job could not start."), "Error: " + (e.message ?: "the video job could not start.")) }
                    if (out.ok) {
                        try { VideoPollWorker.enqueue(applicationContext) } catch (e: Exception) { }
                    }
                    out
                },
                onSkillUsed = { name -> usedSkills.add(name) },
                userRequest = run.prompt,
                chatKey = "bot-${bot.id}",
                onDraftCard = draftSink,
                draftSessionId = draftSession,
                onFileMade = recordMadeFile
            )
            val prior = memory.recentMessages(20).filter { it.role == "user" || it.role == "assistant" }.toMutableList()
            if (prior.none { it.role == "user" && it.content.trim() == run.prompt.trim() }) {
                prior.add(ChatMessage("user", run.prompt))
            }
            val system = BotPrompt.single(bot, memory.promptBlock(run.prompt), db.skills(bot.id)) +
                "\n\nYou are running in the background while Corbin may have closed the app or put the phone down. " +
                "Keep going until the job is done. Use the same tools, helpers and rules as a normal chat. " +
                "Write progress notes in short plain words for Corbin, with no tool names, no JSON and no file paths. " +
                "When you are done, give the real answer plainly and say if you need Corbin."
            val agent = Agent(ModelClient())
            val raw = agent.run(
                endpoints = endpoints,
                maxSteps = 30,
                history = prior,
                tools = tools,
                system = system,
                purpose = if (overrideOn) BotModelRules.purpose("Background run", bot.name, bot.model) else "Background run",
                onModelSwitch = { line -> Log.i(TAG, "RUN SWITCH: ${line.take(140)}") },
                onStepNote = { note ->
                    val clean = RunQueueRules.oneLine(note, 140)
                    if (clean.isNotBlank()) {
                        step++
                        db.updateRunProgress(run.id, step, clean)
                        noteHandoffProgress(clean)
                    }
                },
                onStepStart = { label ->
                    step++
                    val note = RunQueueRules.oneLine(label, 140)
                    db.updateRunProgress(run.id, step, note.ifBlank { RunQueueRules.RUNNING_LINE })
                    noteHandoffProgress(note.ifBlank { RunQueueRules.RUNNING_LINE })
                },
                onStepEnd = { _, _, _ -> checkHandoffCancel() }
            )
            LastModelUsed.set(applicationContext, bot.id, agent.lastUsed)
            val baseAnswer = Agent.visibleAnswer(raw).trim().ifBlank { "that run finished without an answer." }
            val answer = BotModelAllowlist.unattendedResult(policy, baseAnswer) + SkillRules.feedbackLine(usedSkills)
            val status = RunQueueRules.statusForResult(answer)
            val away = !RookApp.isForeground
            val card = if (away) RunQueueRules.keptGoingLine(false) + "\n\n" + answer else answer
            val madeFiles = synchronized(handoffFiles) { handoffFiles.toList() }
            finish(db, run, status, answer, away, cardOverride = card, handoffFiles = madeFiles)
            finished = true
            try { newTeam.shutdown() } catch (e: Exception) { }
            Result.success()
        } catch (e: Exception) {
            if (!finished) {
                val curH = if (handoffId.isNotBlank()) try { db.handoff(handoffId) } catch (x: Exception) { null } else null
                if (curH != null && (curH.cancelRequested || curH.state == HandoffRules.STATE_CANCELLED || (e.message ?: "") == "HANDOFF_CANCELLED")) {
                    val nowC = System.currentTimeMillis()
                    db.finishRun(run.id, RunQueueStatus.INTERRUPTED, HandoffRules.CANCELLED_LINE, nowC, !RookApp.isForeground)
                    try { HandoffRuntime.applyToRun(db, curH, handoffMachineId) } catch (x: Exception) { }
                } else {
                    val line = "Error: " + (e.message ?: "that run failed")
                    finish(db, run, RunQueueStatus.FAILED, line, !RookApp.isForeground)
                }
            }
            Result.success()
        } finally {
            RunWorkerGuard.leave(id)
            try {
                val nm = applicationContext.getSystemService(Context.NOTIFICATION_SERVICE) as? NotificationManager
                nm?.cancel(FOREGROUND_ID)
            } catch (e: Exception) { }
        }
    }

    private fun foregroundInfo(run: RunRecord): ForegroundInfo {
        val ctx = applicationContext
        if (Build.VERSION.SDK_INT >= 26) {
            val nm = ctx.getSystemService(Context.NOTIFICATION_SERVICE) as? NotificationManager
            val ch = NotificationChannel(CHANNEL_FOREGROUND, "Rook background work", NotificationManager.IMPORTANCE_LOW)
            ch.description = "Shows while Rook keeps working with the app closed"
            nm?.createNotificationChannel(ch)
        }
        val open = Intent(ctx, MainActivity::class.java).apply {
            action = Notifier.ACTION_OPEN_RUN
            putExtra(Notifier.EXTRA_RUN_ID, run.id)
            putExtra("bot_id", run.botId)
            flags = Intent.FLAG_ACTIVITY_SINGLE_TOP or Intent.FLAG_ACTIVITY_CLEAR_TOP
        }
        val pi = PendingIntent.getActivity(
            ctx, FOREGROUND_ID, open,
            PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE
        )
        val n = NotificationCompat.Builder(ctx, CHANNEL_FOREGROUND)
            .setSmallIcon(R.drawable.ic_stat_fixer)
            .setContentTitle("Rook is working in the background")
            .setContentText("I kept going while you were away.")
            .setOngoing(true)
            .setOnlyAlertOnce(true)
            .setContentIntent(pi)
            .build()
        return if (Build.VERSION.SDK_INT >= 29) {
            ForegroundInfo(FOREGROUND_ID, n, ServiceInfo.FOREGROUND_SERVICE_TYPE_DATA_SYNC)
        } else ForegroundInfo(FOREGROUND_ID, n)
    }

    private fun finish(
        db: MemoryDb,
        run: RunRecord,
        status: String,
        result: String,
        away: Boolean,
        cardOverride: String? = null,
        handoffFiles: List<HandoffFile> = emptyList(),
        missingKey: Boolean = false
    ) {
        val now = System.currentTimeMillis()
        try { db.setRunActionLog(run.id, WebActionJournal.snapshotJson()); WebActionJournal.clear() } catch (e: Exception) { }
        db.finishRun(run.id, status, result, now, away)
        if (run.handoffId.isNotBlank()) {
            try {
                val cur = db.handoff(run.handoffId)
                if (cur != null) {
                    val mid = run.machineId.ifBlank { MachineIdentity.id(applicationContext) }
                    val mname = run.machineName.ifBlank { MachineIdentity.name(applicationContext) }
                    if (cur.cancelRequested || cur.state == HandoffRules.STATE_CANCELLED) {
                        db.finishRun(run.id, RunQueueStatus.INTERRUPTED, HandoffRules.CANCELLED_LINE, now, away)
                    } else {
                        val ok = status == RunQueueStatus.DONE || status == RunQueueStatus.NEEDS_YOU
                        val next = HandoffRules.finish(cur, mid, ok, result, if (ok) handoffFiles else emptyList(), now, missingKey)
                        val final = HandoffRuntime.publishUpdateBlocking(db, next, now)
                        if (final.cancelRequested || final.state == HandoffRules.STATE_CANCELLED) {
                            db.finishRun(run.id, RunQueueStatus.INTERRUPTED, HandoffRules.CANCELLED_LINE, now, away)
                        } else if (final.state == HandoffRules.STATE_FAILED && final.missingKey) {
                            db.finishRun(run.id, RunQueueStatus.FAILED, HandoffRules.missingKeyLine(mname), now, away)
                        }
                    }
                }
            } catch (e: Exception) { }
        }
        val updated = db.run(run.id) ?: return
        // Piece 63: a finished trigger job updates that trigger's last result.
        if (run.source.startsWith("trigger:")) {
            val ok = status == RunQueueStatus.DONE || status == RunQueueStatus.NEEDS_YOU
            try { EventTriggerEngine.onRunFinished(applicationContext, run.source, ok, result, if (ok) "" else result) } catch (e: Exception) { }
        }
        // Piece 64: a finished bot wake-up leaves its answer or a plain failure line on the alarm.
        if (run.source.startsWith("alarm:")) {
            val ok = status == RunQueueStatus.DONE || status == RunQueueStatus.NEEDS_YOU
            try { AlarmBridge.onRunFinished(applicationContext, run.source, ok, result) } catch (e: Exception) { }
        }
        // One notification per finished run, with the real result line. Respect settings and Abliterated mode.
        if (status != RunQueueStatus.INTERRUPTED) {
            val allowed = Notifier.canNotify(applicationContext) && BotNotifyRules.allows(applicationContext, run.botId)
            if (allowed) {
                val posted = Notifier.postRunFinished(
                    applicationContext, run.id, run.botId, status, result
                )
                if (posted) db.markRunNotified(run.id)
            }
        }
        if (cardOverride != null) {
            Log.i(TAG, "RUN DONE id=${run.id} status=$status line=${RunQueueRules.oneLine(result, 160)}")
        }
    }

    companion object {
        const val TAG = "RookRun"
        const val CHANNEL_FOREGROUND = "rook_background"
        const val FOREGROUND_ID = 6240
        const val WORK_PREFIX = "rook_run_"

        fun enqueue(context: Context, runId: Long) {
            val req = OneTimeWorkRequestBuilder<RunWorker>()
                .setInputData(workDataOf("run_id" to runId))
                .addTag("rook_run")
                .build()
            WorkManager.getInstance(context.applicationContext)
                .enqueueUniqueWork(WORK_PREFIX + runId, ExistingWorkPolicy.KEEP, req)
        }
    }
}

/** Runs on process start: queued runs resume, running runs from a dead process become the plain interrupted line. */
object RunQueueRecovery {
    private val once = AtomicBoolean(false)

    fun recoverOnStart(context: Context) {
        if (!once.compareAndSet(false, true)) return
        val app = context.applicationContext
        Thread {
            try {
                val db = MemoryDb(app)
                if (ModePrefs.isAbliterated(app)) {
                    // Nothing from Abliterated mode is kept or continued.
                    db.clearRuns()
                    return@Thread
                }
                db.resetInterruptedDelivery()
                RunQueueRules.recover(db, System.currentTimeMillis()) { r ->
                    RunWorker.enqueue(app, r.id)
                }
                ProofSeed.keepLiveRun(db)
            } catch (e: Exception) {
                Log.i(RunWorker.TAG, "RUN RECOVER failed: ${e.message}")
            }
        }.start()
    }

    /** Test hook: reset the once gate. */
    fun resetForTests() { once.set(false) }
}
