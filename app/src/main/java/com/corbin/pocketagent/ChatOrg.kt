package com.corbin.pocketagent

import java.text.SimpleDateFormat
import java.util.Calendar
import java.util.Date
import java.util.Locale

/** One named chat session inside a bot. Memory stays on the bot, not the session. */
data class ChatSession(
    val id: Long,
    val botId: Long,
    val title: String,
    val pinned: Boolean = false,
    val hidden: Boolean = false,
    val unread: Int = 0,
    val createdAt: Long = 0L,
    val updatedAt: Long = 0L,
    val lastLine: String = "",
    val channelId: Long = ChannelRules.DEFAULT_ID
)

data class BotSection(val name: String, val bots: List<Bot>)

/** One text match in a chat message: message index and character offsets. */
data class FindMatch(val messageIndex: Int, val start: Int, val length: Int)

data class LiveState(val key: String, val label: String, val line: String)

/** Pure chat organisation rules. Mirrors desktop/src/lib/chat-org.js. */
object ChatOrgRules {
    const val DAY_MS = 24L * 60L * 60L * 1000L
    const val MAX_TITLE = 48
    val DEFAULT_SECTIONS = listOf("Daily", "Work", "Team", "Bots")
    val GROUP_LABELS = listOf(
        "today" to "Today",
        "yesterday" to "Yesterday",
        "week" to "This week",
        "older" to "Older"
    )
    private val GREETING = setOf(
        "hi", "hello", "hey", "yo", "ok", "okay", "thanks", "thank", "please", "can", "could", "would",
        "will", "you", "your", "me", "my", "i", "we", "us", "just", "need", "want", "and", "tell", "ask"
    )

    fun oneLine(value: String?, max: Int = 120): String {
        val s = (value ?: "").replace(Regex("\\s+"), " ").trim()
        val n = max.coerceAtLeast(1)
        return if (s.length > n) s.take(n - 1).trimEnd() + "\u2026" else s
    }

    fun cleanText(value: String?): String {
        var s = value ?: ""
        s = s.replace(Regex("```[\\s\\S]*?```"), " ")
        s = s.replace(Regex("`([^`]*)`"), "$1")
        s = s.replace(Regex("!\\[[^\\]]*\\]\\([^)]*\\)"), " ")
        s = s.replace(Regex("\\[([^\\]]*)\\]\\([^)]*\\)"), "$1")
        s = s.replace(Regex("https?://\\S+", RegexOption.IGNORE_CASE), " ")
        s = s.replace(Regex("^[\\s>#*\\-\u2022\\d.)]+"), "")
        s = s.replace(Regex("[*_~#]+"), "")
        return s.replace(Regex("\\s+"), " ").trim()
    }

    private fun cleanWord(w: String): String = w.replace(Regex("^[^A-Za-z0-9]+|[^A-Za-z0-9']+$"), "")

    /** Short title from the first real user exchange. Keeps articles and prepositions so it reads naturally. */
    fun suggestTitle(input: String?): String {
        val source = cleanText(input)
        if (source.isEmpty()) return "New chat"
        val words = source.split(" ").map { cleanWord(it) }.filter { it.isNotEmpty() }
        val meaningful = words.filter { it.lowercase(Locale.US) !in GREETING }
        val picked = (if (meaningful.isNotEmpty()) meaningful else words).take(6)
        var title = picked.joinToString(" ").trim()
        if (title.isEmpty()) return "New chat"
        if (title.length > MAX_TITLE) title = title.take(MAX_TITLE - 1).trimEnd() + "\u2026"
        return title.replaceFirstChar { it.uppercase(Locale.US) }
    }

    fun <T> suggestTitleForMessages(messages: List<T>): String {
        // Callers pass ChatMessage, but keep this object free of Android types by accepting plain pairs.
        return "New chat"
    }

    fun suggestTitleFromMessages(messages: List<ChatMessage>): String {
        val first = messages.firstOrNull { it.role.equals("user", true) && cleanText(it.content).isNotEmpty() }
        val fallback = messages.firstOrNull { cleanText(it.content).isNotEmpty() }
        return suggestTitle((first ?: fallback)?.content ?: "")
    }

    fun dayStart(at: Long): Long {
        val c = Calendar.getInstance()
        c.timeInMillis = at
        c.set(Calendar.HOUR_OF_DAY, 0)
        c.set(Calendar.MINUTE, 0)
        c.set(Calendar.SECOND, 0)
        c.set(Calendar.MILLISECOND, 0)
        return c.timeInMillis
    }

    fun groupKey(at: Long, now: Long): String {
        if (at <= 0L) return "older"
        val today = dayStart(now)
        val day = dayStart(at)
        if (day == today) return "today"
        if (day == today - DAY_MS) return "yesterday"
        if (day > today - 7L * DAY_MS) return "week"
        return "older"
    }

    /** Groups sessions into Today, Yesterday, This week and Older. Pinned first, hidden skipped. */
    fun groupChats(sessions: List<ChatSession>, now: Long, includeHidden: Boolean = false): List<Pair<String, List<ChatSession>>> {
        val list = sessions.filter { includeHidden || !it.hidden }
            .sortedWith(compareByDescending<ChatSession> { it.pinned }.thenByDescending { it.updatedAt }.thenByDescending { it.id })
        val out = mutableListOf<Pair<String, List<ChatSession>>>()
        for ((key, label) in GROUP_LABELS) {
            val items = list.filter { groupKey(it.updatedAt.takeIf { t -> t > 0L } ?: it.createdAt, now) == key }
            if (items.isNotEmpty()) out.add(label to items)
        }
        return out
    }

    /** All text matches in chat order. Empty query finds nothing. */
    fun findMatches(messages: List<ChatMessage>, query: String?): List<FindMatch> {
        val q = (query ?: "").trim().lowercase(Locale.US)
        if (q.isEmpty()) return emptyList()
        val out = mutableListOf<FindMatch>()
        messages.forEachIndexed { i, m ->
            val text = m.content.lowercase(Locale.US)
            var from = 0
            while (from <= text.length - q.length) {
                val at = text.indexOf(q, from)
                if (at < 0) break
                out.add(FindMatch(i, at, q.length))
                from = at + q.length.coerceAtLeast(1)
            }
        }
        return out
    }

    fun stepMatch(matches: List<FindMatch>, index: Int, dir: Int): Int {
        val count = matches.size
        if (count == 0) return -1
        if (index < 0) return if (dir < 0) count - 1 else 0
        val next = index + (if (dir < 0) -1 else 1)
        return ((next % count) + count) % count
    }

    fun unreadForBot(sessions: List<ChatSession>, botId: Long): Int =
        sessions.filter { !it.hidden && it.botId == botId }.sumOf { it.unread.coerceAtLeast(0) }

    fun totalUnread(sessions: List<ChatSession>, extraWaiting: Int = 0): Int =
        sessions.filter { !it.hidden }.sumOf { it.unread.coerceAtLeast(0) } + extraWaiting.coerceAtLeast(0)

    fun sectionName(value: String?): String = oneLine(value, 20).replace("[<>]".toRegex(), "").ifBlank { "Bots" }

    /** Pinned first, then the order he set, then name. Hidden left out unless includeHidden. */
    fun organizeBots(bots: List<Bot>, sectionOrder: List<String> = DEFAULT_SECTIONS, includeHidden: Boolean = false): List<BotSection> {
        val order = mutableListOf<String>()
        for (raw in sectionOrder.ifEmpty { DEFAULT_SECTIONS }) {
            val n = sectionName(raw)
            if (n.isNotEmpty() && n !in order) order.add(n)
        }
        if ("Bots" !in order) order.add("Bots")
        val visible = bots.filter { includeHidden || !it.hidden }
        val names = order.toMutableList()
        for (b in visible) {
            val n = sectionName(b.section)
            if (n !in names) names.add(n)
        }
        val out = mutableListOf<BotSection>()
        for (name in names) {
            val items = visible.filter { sectionName(it.section) == name }
                .sortedWith(compareByDescending<Bot> { it.pinned }.thenBy { it.order }.thenBy { it.name.lowercase(Locale.US) }.thenBy { it.id })
            if (items.isNotEmpty()) out.add(BotSection(name, items))
        }
        return out
    }

    /** Moves one bot one step up or down inside its section and returns id to new order values. */
    fun moveBot(bots: List<Bot>, botId: Long, dir: Int): List<Pair<Long, Int>> {
        val all = bots.filter { !it.hidden }
        val target = all.firstOrNull { it.id == botId } ?: return emptyList()
        val section = sectionName(target.section)
        val list = all.filter { sectionName(it.section) == section }
            .sortedWith(compareByDescending<Bot> { it.pinned }.thenBy { it.order }.thenBy { it.name.lowercase(Locale.US) })
            .toMutableList()
        val i = list.indexOfFirst { it.id == target.id }
        val j = i + (if (dir < 0) -1 else 1)
        if (i >= 0 && j >= 0 && j < list.size) {
            val tmp = list[i]
            list[i] = list[j]
            list[j] = tmp
        }
        return list.mapIndexed { idx, b -> b.id to idx }
    }

    /** Live bot state in person voice: Working, Waiting for you or Idle. */
    fun liveState(bot: Bot, runs: List<RunRecord> = emptyList(), waiting: Int = 0, busy: Boolean = false): LiveState {
        val wait = waiting.coerceAtLeast(0)
        val active = runs.firstOrNull { it.status == RunQueueStatus.RUNNING } ?: runs.firstOrNull { it.status == RunQueueStatus.QUEUED }
        if (bot.paused) return LiveState("paused", "Idle", "paused for now.")
        if (wait > 0) return LiveState("waiting", "Waiting for you", if (wait == 1) "needs your approval to keep going." else "needs $wait approvals to keep going.")
        if (active != null || busy) {
            val step = active?.lastNote?.takeIf { it.isNotBlank() }
            val prompt = active?.prompt?.let { oneLine(it, 36) } ?: ""
            val line = when {
                step != null -> oneLine(step, 60).lowercase(Locale.US)
                prompt.isNotEmpty() -> "working on \"$prompt\"..."
                else -> "working on the answer..."
            }
            return LiveState("working", "Working", line)
        }
        val job = oneLine(bot.job, 60)
        return LiveState("idle", "Idle", if (job.isNotEmpty()) job.lowercase(Locale.US) else "here when you need help.")
    }

    fun timeLabel(at: Long, now: Long): String {
        if (at <= 0L) return ""
        val key = groupKey(at, now)
        if (key == "today") return SimpleDateFormat("HH:mm", Locale.US).format(Date(at))
        if (key == "yesterday") return "Yesterday"
        return SimpleDateFormat("MMM d", Locale.US).format(Date(at))
    }
}
