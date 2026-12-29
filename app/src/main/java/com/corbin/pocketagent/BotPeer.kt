package com.corbin.pocketagent

import java.util.Locale

/**
 * Piece 77: bots as coworkers. One bot can look at what another bot he owns is doing
 * and what it found. Read only: never edits another bot's run and never starts a run.
 * Same words and rules as desktop/src/lib/bot-peer.js.
 */
data class BotPeerResult(val ok: Boolean, val text: String)

interface BotPeerStore {
    fun peerBots(): List<Bot>
    fun peerRuns(): List<RunRecord>
    fun peerApprovals(): List<ApprovalRecord>
}

class DbBotPeerStore(private val db: MemoryDb) : BotPeerStore {
    override fun peerBots(): List<Bot> = db.bots()
    override fun peerRuns(): List<RunRecord> = db.runs(100)
    override fun peerApprovals(): List<ApprovalRecord> = db.approvals()
}

object BotPeerRules {
    const val TOOL = "peer_bot"
    const val ABL_OFF = "Other bots are off in Abliterated mode. Nothing was read or changed."
    const val OPTION_TITLE = "Coworkers"
    const val OPTION_LABEL = "Let other bots see this bot's work"
    const val OPTION_HELP = "On by default. Off keeps this bot out of reach of the others: they cannot list it or read its runs. A hidden bot stays hidden. Abliterated mode never reads or writes."
    const val EMPTY_LIST = "There are no other bots to check right now."
    const val UNKNOWN = "I can't see a bot by that name. Nothing was read."
    const val DENIED = "is kept out of reach of other bots. I can't look at its run."
    const val SELF = "That's me. Pick another bot to check on."
    const val NEEDS_NAME = "Which bot should I check on? Tell me its name."

    /** Cleans any real text into one plain person line: no tool names, paths or JSON. */
    fun cleanText(raw: String, fallback: String = "working on the task", max: Int = 170): String {
        var s = raw.replace(Regex("```[\\s\\S]*?```"), " ")
        s = s.replace(Regex("\\{[^{}]*\\}"), " ")
        s = s.replace(Regex("\\[[^\\[\\]]*\\]"), " ")
        val names = (BotPermissions.TOOL_NAMES + listOf(TOOL, "peer_bot", "tool_result", "TOOL RESULT")).distinct()
        for (name in names) {
            if (name.isBlank()) continue
            s = s.replace(Regex("(?i)\\b${Regex.escape(name)}\\b"), " ")
        }
        s = s.replace(Regex("(?i)(?:[a-z]:\\\\[^\\s,;]+|(?<![\\w])/(?:[\\w.-]+/)+[\\w.-]+)"), "a file")
        s = s.replace(Regex("\\b[a-z][a-z0-9]*(?:_[a-z0-9]+)+\\b"), " ")
        s = s.replace(Regex("(?i)\\bjson\\b"), " ")
        s = s.replace(Regex("\\s+"), " ").trim().trim('-', '*', '•', ':', ',', ';').trim()
        if (s.isEmpty()) s = fallback
        if (s.length > max) {
            val cut = s.take(max)
            val end = cut.lastIndexOfAny(charArrayOf('.', '!', '?', ' '))
            s = (if (end > max / 2) cut.take(end) else cut).trimEnd(' ', ',', ';', ':') + "…"
        }
        return s
    }

    fun shortAnswer(raw: String, max: Int = 150): String {
        val clean = cleanText(raw, fallback = "it finished without an answer.", max = max)
            .replace(Regex("(?i)^error:\\s*"), "")
            .trim()
        if (clean.isEmpty()) return "it finished without an answer."
        val cut = clean.indexOfFirst { it == '.' || it == '!' || it == '?' }
        return if (cut >= 0 && cut < max) clean.substring(0, cut + 1) else clean
    }

    fun lowerFirst(s: String): String = if (s.isEmpty()) s else s.replaceFirstChar { it.lowercase(Locale.US) }

    fun stateLabelFor(active: Boolean, waiting: Int): String = when {
        waiting > 0 -> "Waiting for you"
        active -> "Working"
        else -> "Idle"
    }
}

class BotPeerController(
    private val store: BotPeerStore,
    private val incognito: () -> Boolean = { false }
) {
    private data class Snapshot(
        val bot: Bot,
        val state: String,
        val line: String,
        val text: String
    )

    private fun waitingFor(botId: Long): List<ApprovalRecord> =
        store.peerApprovals().filter { it.botId == botId && it.status.equals("waiting", true) }

    private fun activeRun(botId: Long): RunRecord? =
        store.peerRuns().filter { it.botId == botId && it.kind != "video" && (it.status == RunQueueStatus.RUNNING || it.status == RunQueueStatus.QUEUED) }
            .maxByOrNull { it.startedAt }

    private fun lastRun(botId: Long): RunRecord? =
        store.peerRuns().filter { it.botId == botId && it.kind != "video" && it.status != RunQueueStatus.RUNNING && it.status != RunQueueStatus.QUEUED }
            .maxByOrNull { if (it.finishedAt > 0L) it.finishedAt else it.startedAt }

    private fun doing(run: RunRecord): String {
        val note = run.lastNote.trim()
        if (note.isNotEmpty() && note.lowercase(Locale.US) != RunQueueRules.RUNNING_LINE) {
            return BotPeerRules.cleanText(note, fallback = "working on ${BotPeerRules.cleanText(run.prompt, "the task", 80)}", max = 90)
        }
        val goal = BotPeerRules.cleanText(run.prompt, fallback = "the task", max = 90)
        return BotPeerRules.cleanText("working on $goal", fallback = "working on the task", max = 90)
    }

    private fun finishedHeadline(bot: Bot, run: RunRecord): String {
        val found = BotPeerRules.shortAnswer(run.result)
        val low = found.lowercase(Locale.US)
        val trimmed = found.trimEnd('.', '!', '?')
        return when {
            low.startsWith("found ") || low.startsWith("i found ") ->
                "${bot.name} finished and ${BotPeerRules.lowerFirst(trimmed)}, here is the short version."
            else -> "${bot.name} finished, here is the short version: $found"
        }
    }

    private fun snapshot(bot: Bot): Snapshot {
        val waiting = waitingFor(bot.id)
        if (waiting.isNotEmpty()) {
            val what = BotPeerRules.cleanText(waiting.first().what, fallback = "your answer", max = 80)
            val line = "waiting for you to answer on $what"
            val text = "${bot.name} is waiting for you. It needs your answer on $what. I won't answer for it."
            return Snapshot(bot, "Waiting for you", line, text)
        }
        val active = activeRun(bot.id)
        if (active != null) {
            val act = doing(active)
            val step = maxOf(1, active.step)
            val goal = BotPeerRules.cleanText(active.prompt, fallback = "this job", max = 100)
            val foundSoFar = BotPeerRules.cleanText(active.lastNote, fallback = "it is still working on it", max = 120)
            val text = "${bot.name} is still $act. It is on step $step.\nGoal: $goal\nWhat it found so far: $foundSoFar"
            return Snapshot(bot, "Working", "step $step, $act", text)
        }
        val last = lastRun(bot.id)
        if (last == null) {
            val job = BotPeerRules.cleanText(bot.job, fallback = "", max = 90)
            val line = if (bot.paused) "paused" else if (job.isNotEmpty()) "ready for: $job" else "not working on anything right now"
            val text = if (bot.paused) "${bot.name} is idle. It is paused right now."
            else if (job.isNotEmpty()) "${bot.name} is idle. It is not working on anything right now. Its job: $job"
            else "${bot.name} is idle. It is not working on anything right now."
            return Snapshot(bot, "Idle", line, text)
        }
        return when (last.status) {
            RunQueueStatus.DONE, RunQueueStatus.FAILED -> {
                val goal = BotPeerRules.cleanText(last.prompt, fallback = "the last job", max = 100)
                val headline = if (last.status == RunQueueStatus.DONE) finishedHeadline(bot, last)
                else "${bot.name} finished with a problem: ${BotPeerRules.shortAnswer(last.result)}"
                val line = if (last.status == RunQueueStatus.DONE) "last run: ${BotPeerRules.shortAnswer(last.result, 80)}"
                else "last run had a problem: ${BotPeerRules.shortAnswer(last.result, 80)}"
                val text = "$headline\nGoal: $goal\nFinal answer: ${BotPeerRules.shortAnswer(last.result, 220)}"
                Snapshot(bot, "Idle", line, text)
            }
            RunQueueStatus.NEEDS_YOU -> {
                val what = BotPeerRules.cleanText(last.prompt, fallback = "your answer", max = 80)
                val text = "${bot.name} is waiting for you. It needs your answer on $what. I won't answer for it."
                Snapshot(bot, "Waiting for you", "waiting for you to answer on $what", text)
            }
            RunQueueStatus.INTERRUPTED -> {
                val goal = BotPeerRules.cleanText(last.prompt, fallback = "the last job", max = 90)
                Snapshot(bot, "Idle", "last run stopped before it finished", "${bot.name} is idle. Its last run stopped before it finished. Goal: $goal")
            }
            else -> Snapshot(bot, "Idle", "not working on anything right now", "${bot.name} is idle. It is not working on anything right now.")
        }
    }

    private fun visibleForOthers(callerId: Long): List<Bot> =
        store.peerBots().filter { !it.archived && !it.hidden && it.peerOpen && it.id != callerId }

    fun list(callerId: Long): BotPeerResult {
        if (incognito()) return BotPeerResult(false, BotPeerRules.ABL_OFF)
        val peers = visibleForOthers(callerId)
        if (peers.isEmpty()) return BotPeerResult(true, BotPeerRules.EMPTY_LIST)
        val lines = peers.map { b ->
            val s = snapshot(b)
            "- ${b.name} — ${s.state}: ${s.line}"
        }
        return BotPeerResult(true, "Other bots you have:\n" + lines.joinToString("\n"))
    }

    fun read(callerId: Long, wanted: String): BotPeerResult {
        if (incognito()) return BotPeerResult(false, BotPeerRules.ABL_OFF)
        val name = wanted.trim()
        if (name.isEmpty()) return BotPeerResult(false, BotPeerRules.NEEDS_NAME)
        val all = store.peerBots()
        val idWanted = name.toLongOrNull()
        val bot = all.firstOrNull { (idWanted != null && it.id == idWanted) || it.name.equals(name, ignoreCase = true) }
            ?: return BotPeerResult(false, BotPeerRules.UNKNOWN)
        if (bot.id == callerId) return BotPeerResult(false, BotPeerRules.SELF)
        if (bot.archived || bot.hidden) return BotPeerResult(false, BotPeerRules.UNKNOWN)
        if (!bot.peerOpen) return BotPeerResult(false, "${bot.name} ${BotPeerRules.DENIED}")
        return BotPeerResult(true, snapshot(bot).text)
    }
}
