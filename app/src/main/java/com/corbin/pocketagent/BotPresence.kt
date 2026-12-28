package com.corbin.pocketagent

import java.util.Locale

/**
 * Piece 59: pure bot contact rules. Mirrors desktop/src/lib/bot-presence.js.
 * The Bots list shows one face, name, purpose and live status for each bot.
 */
object BotPresenceRules {
    const val WORKING = "working"
    const val WAITING = "waiting"
    const val PAUSED = "paused"
    const val IDLE = "idle"

    data class Presence(val key: String, val label: String, val waiting: Int = 0)

    fun initials(name: String): String {
        val words = name.trim().split(Regex("\\s+")).filter { it.isNotEmpty() }
        if (words.isEmpty()) return "R"
        if (words.size == 1) return words[0].take(2).uppercase(Locale.US)
        return (words[0].take(1) + words[1].take(1)).uppercase(Locale.US)
    }

    fun status(bot: Bot, waitingCount: Int = 0, working: Boolean = false): Presence {
        val count = waitingCount.coerceAtLeast(0)
        if (bot.paused) return Presence(PAUSED, "Paused")
        if (count > 0) return Presence(WAITING, "Waiting on you", count)
        if (working) return Presence(WORKING, "Working")
        return Presence(IDLE, "Idle")
    }

    fun waitingFor(waiting: List<ApprovalRecord>, botId: Long, botName: String): Int =
        waiting.count { it.botId == botId || it.botName == botName }

    fun workingFor(tasks: List<TaskItem>): Boolean = tasks.any { it.status == TaskStatus.WORKING }

    fun purpose(job: String): String = job.trim().replace(Regex("\\s+"), " ").ifBlank { "Here when you need help." }

    fun waitingLine(p: Presence): String =
        if (p.waiting > 0) "${p.label} · ${p.waiting} approval${if (p.waiting == 1) "" else "s"} waiting" else p.label
}
