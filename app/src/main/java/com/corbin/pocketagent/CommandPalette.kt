package com.corbin.pocketagent

import java.util.Locale

/**
 * Piece 84: one command palette that finds and opens things that really exist on this device.
 * Pure matching, ranking and recent rules so they can be unit tested without Android.
 */
data class CommandPaletteEntry(
    val id: String,
    val title: String,
    val section: String,
    val updatedAt: Long = 0L,
    val pinned: Boolean = false
)

object CommandPaletteRules {
    const val SECTION_CHANNELS = "Channels"
    const val SECTION_BOTS = "Bots"
    const val SECTION_CHATS = "Chats"
    const val SECTION_TEAMS = "Teams"
    const val SECTION_SCREENS = "Screens"
    const val SECTION_SKILLS = "Skills"
    const val SECTION_ACTIONS = "Actions"

    const val ACT_NEW_CHAT = "action:new_chat"
    const val ACT_START_JOB = "action:start_job"
    const val ACT_NEW_BOT = "action:new_bot"
    const val ACT_APPROVALS = "action:approvals"
    const val ACT_VAULT = "action:vault"
    const val ACT_ALARMS = "action:alarms"
    const val ACT_LIBRARY = "action:library"
    const val ACT_MARKETPLACE = "action:marketplace"
    const val ACT_TOGGLE_MODE = "action:toggle_mode"

    /** Main actions that exist on this device. Vault and New bot are Normal-only. */
    fun actions(abliterated: Boolean): List<CommandPaletteEntry> {
        val out = mutableListOf(
            CommandPaletteEntry(ACT_NEW_CHAT, "New chat", SECTION_ACTIONS),
            CommandPaletteEntry(ACT_START_JOB, "Start a job", SECTION_ACTIONS),
            CommandPaletteEntry(ACT_APPROVALS, "Approvals", SECTION_ACTIONS),
            CommandPaletteEntry(ACT_ALARMS, "Alarms", SECTION_ACTIONS),
            CommandPaletteEntry(ACT_LIBRARY, "Library", SECTION_ACTIONS),
            CommandPaletteEntry(ACT_MARKETPLACE, "Marketplace", SECTION_ACTIONS),
            CommandPaletteEntry(ACT_TOGGLE_MODE, "Toggle mode", SECTION_ACTIONS)
        )
        if (!abliterated) {
            out.add(2, CommandPaletteEntry(ACT_NEW_BOT, "New bot", SECTION_ACTIONS))
            out.add(5, CommandPaletteEntry(ACT_VAULT, "Vault", SECTION_ACTIONS))
        }
        return out
    }

    /** Builds the real list from current device data. Never includes hidden bots, their chats or their skills. */
    fun buildItems(
        bots: List<Bot>,
        sessions: List<ChatSession>,
        skills: List<Skill>,
        teams: List<TeamRecord>,
        screens: List<CommandPaletteEntry>,
        abliterated: Boolean,
        channels: List<Channel> = emptyList()
    ): List<CommandPaletteEntry> {
        val visibleBots = if (abliterated) emptyList() else bots.filter { !it.archived && !it.hidden }
        val visibleIds = visibleBots.map { it.id }.toSet()
        val out = mutableListOf<CommandPaletteEntry>()

        // Channels: recent first. Abliterated mode never lists or reads a channel.
        if (!abliterated) {
            for (ch in ChannelRules.recentFirst(channels)) {
                if (ch.name.isBlank()) continue
                // Recent channels first; Main is not pinned above more recent channels.
                out.add(CommandPaletteEntry("channel:${ch.id}", ch.name.trim(), SECTION_CHANNELS, ch.lastUsedAt, false))
            }
        }

        // Bots: only the name, never instructions, keys or other private fields.
        for (b in visibleBots) {
            if (b.name.isBlank()) continue
            out.add(CommandPaletteEntry("bot:${b.id}", b.name.trim(), SECTION_BOTS, b.createdAt, b.pinned))
        }

        // Chats: only the real chat title. Never lastLine or message text.
        if (!abliterated) {
            for (s in sessions) {
                if (s.hidden || s.botId !in visibleIds) continue
                val title = s.title.trim().ifBlank { "New chat" }
                out.add(CommandPaletteEntry("chat:${s.botId}:${s.id}", title, SECTION_CHATS, maxOf(s.updatedAt, s.createdAt), s.pinned))
            }
        }

        // Teams: only teams made of visible bots; a team containing a hidden bot stays out.
        if (!abliterated) {
            for (t in teams) {
                if (t.name.isBlank()) continue
                if (t.botIds.isEmpty() || t.botIds.any { it !in visibleIds }) continue
                out.add(CommandPaletteEntry("team:${t.id}", t.name.trim(), SECTION_TEAMS, maxOf(t.updatedAt, t.createdAt)))
            }
        }

        // Saved skills: only the name, never steps or whenToUse text that could hold private details.
        if (!abliterated) {
            for (sk in skills) {
                if (sk.botId !in visibleIds || sk.name.isBlank()) continue
                out.add(CommandPaletteEntry("skill:${sk.botId}:${sk.id}", sk.name.trim(), SECTION_SKILLS, maxOf(sk.updatedAt, sk.createdAt)))
            }
        }

        // Screens: only real routes handled by the app. Abliterated never lists the Vault.
        for (sc in screens) {
            if (abliterated && isVaultRoute(sc.id)) continue
            out.add(sc)
        }

        out.addAll(actions(abliterated))
        return out
    }

    fun isVaultRoute(id: String): Boolean =
        id == ACT_VAULT || id == "screen:${OptionsMap.TARGET_VAULT}" || id == "area:${OptionsMap.TARGET_VAULT}"

    /** True for a tool/key/token-looking result. Used as a last guard on titles. */
    fun looksSensitive(text: String): Boolean {
        val low = text.lowercase(Locale.US)
        if (low.contains("sk-") || low.contains("ghp_") || low.contains("gho_") || low.contains("bearer ") || low.contains("api key") || low.contains("password") || low.contains("secret") || low.contains("token")) return true
        // Long unbroken mixed strings are usually keys, not names.
        return Regex("[A-Za-z0-9_\\-]{32,}").containsMatchIn(text)
    }

    /** Fuzzy score: exact and prefix rank highest, then word starts, substrings and subsequences. */
    fun fuzzyScore(text: String, query: String): Int? {
        val rawQ = query.trim().lowercase(Locale.US)
        if (rawQ.isEmpty()) return 0
        val t = text.lowercase(Locale.US)
        if (t == rawQ) return 1000
        if (t.startsWith(rawQ)) return 800 - (t.length - rawQ.length)
        var wordStart = false
        var at = -1
        while (true) {
            at = t.indexOf(rawQ, at + 1)
            if (at < 0) break
            wordStart = at == 0 || !t[at - 1].isLetterOrDigit()
            if (wordStart) break
        }
        if (at >= 0) return if (wordStart) 650 - (t.length - rawQ.length) - at * 2 else 500 - (t.length - rawQ.length) - at * 3
        // Subsequence match with word-boundary and consecutive bonuses.
        var qi = 0
        var last = -2
        var score = 180
        for (i in t.indices) {
            if (qi >= rawQ.length) break
            if (t[i] != rawQ[qi]) continue
            val boundary = i == 0 || !t[i - 1].isLetterOrDigit()
            if (i == last + 1) score += 14
            if (boundary) score += 18
            score -= (i - last - 1).coerceAtLeast(0)
            last = i
            qi++
        }
        if (qi < rawQ.length) return null
        return (score - (t.length - rawQ.length)).coerceAtLeast(1)
    }

    /** Empty box: recents first, then the rest in their real order. Typed box: best match first. */
    fun search(items: List<CommandPaletteEntry>, query: String, recents: List<String>, limit: Int = 80): List<CommandPaletteEntry> {
        val recentRank = HashMap<String, Int>()
        recents.forEachIndexed { idx, id -> if (!recentRank.containsKey(id)) recentRank[id] = idx }
        if (query.trim().isEmpty()) {
            val ordered = items.sortedWith(compareBy<CommandPaletteEntry> { recentRank[it.id] ?: Int.MAX_VALUE }.thenByDescending { it.pinned })
            return ordered.take(limit)
        }
        val scored = mutableListOf<Pair<CommandPaletteEntry, Int>>()
        for (it in items) {
            if (looksSensitive(it.title)) continue
            val titleScore = fuzzyScore(it.title, query)
            val sectionScore = fuzzyScore(it.section, query)?.let { it - 250 }
            val best = listOfNotNull(titleScore, sectionScore).maxOrNull() ?: continue
            scored.add(it to best)
        }
        return scored.sortedWith(
            compareByDescending<Pair<CommandPaletteEntry, Int>> { it.second }
                .thenBy { recentRank[it.first.id] ?: Int.MAX_VALUE }
                .thenByDescending { it.first.pinned }
                .thenBy { it.first.title.lowercase(Locale.US) }
        ).map { it.first }.take(limit)
    }

    /** Moves one id to the front, removes duplicates and keeps the newest few. */
    fun recordRecent(recents: List<String>, id: String, max: Int = 12): List<String> {
        if (id.isBlank()) return recents.take(max)
        val out = mutableListOf(id)
        for (r in recents) if (r.isNotBlank() && r != id && out.size < max) out.add(r)
        return out
    }

    /** Keeps only recents that still exist on this device (and never the Vault in Abliterated). */
    fun validRecents(recents: List<String>, items: List<CommandPaletteEntry>, abliterated: Boolean): List<String> {
        val exists = items.map { it.id }.toSet()
        return recents.filter { it in exists && !(abliterated && isVaultRoute(it)) }.take(12)
    }
}
