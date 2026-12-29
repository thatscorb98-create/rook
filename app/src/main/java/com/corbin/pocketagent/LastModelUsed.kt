package com.corbin.pocketagent

import android.content.Context

/** Piece 80: the plain model label used for the last step, per bot, for the chat header and bot card. */
object LastModelUsed {
    private const val PREFS = "rook_last_model"
    @Volatile private var memory: Map<Long, String> = emptyMap()

    private fun prefs(context: Context?) = context?.getSharedPreferences(PREFS, Context.MODE_PRIVATE)

    fun set(context: Context?, botId: Long, ep: Endpoint?) {
        if (ep == null) return
        val label = BotModelAllowlist.modelLabel(ep)
        memory = memory + (botId to label)
        try {
            prefs(context)?.edit()?.putString("bot_$botId", label)?.apply()
        } catch (e: Exception) { }
    }

    fun setLabel(context: Context?, botId: Long, label: String) {
        val clean = label.trim()
        if (clean.isEmpty()) return
        memory = memory + (botId to clean)
        try {
            prefs(context)?.edit()?.putString("bot_$botId", clean)?.apply()
        } catch (e: Exception) { }
    }

    fun label(context: Context?, botId: Long): String? {
        memory[botId]?.let { return it }
        return try { prefs(context)?.getString("bot_$botId", null) } catch (e: Exception) { null }
    }

    fun headerLine(context: Context?, botId: Long, abliterated: Boolean = false): String {
        if (abliterated) return BotModelRules.ABLITERATED_LINE
        val l = label(context, botId)
        return if (l.isNullOrBlank()) "Last step: no model used yet" else "Last step: $l"
    }

    fun clearForTests() { memory = emptyMap() }
}
