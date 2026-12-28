package com.corbin.pocketagent

import java.text.SimpleDateFormat
import java.util.Calendar
import java.util.Date
import java.util.Locale

/** Piece 59: tidy day separators for chat. Mirrors dayLabelOf in desktop app.js. */
object ChatDayRules {
    fun key(at: Long): String {
        if (at <= 0L) return ""
        val c = Calendar.getInstance()
        c.timeInMillis = at
        return "${c.get(Calendar.YEAR)}-${c.get(Calendar.DAY_OF_YEAR)}"
    }

    fun label(at: Long, now: Long = System.currentTimeMillis()): String {
        if (at <= 0L) return ""
        if (key(at) == key(now)) return "Today"
        val y = Calendar.getInstance()
        y.timeInMillis = now
        y.add(Calendar.DAY_OF_YEAR, -1)
        if (key(at) == key(y.timeInMillis)) return "Yesterday"
        val a = Calendar.getInstance()
        a.timeInMillis = at
        val fmt = if (a.get(Calendar.YEAR) == y.get(Calendar.YEAR)) "MMM d" else "MMM d, yyyy"
        return SimpleDateFormat(fmt, Locale.US).format(Date(at))
    }

    /** Adds a day header only when the day changes. */
    fun withHeaders(rows: List<ChatMessage>, now: Long = System.currentTimeMillis()): List<UiItem> {
        val out = mutableListOf<UiItem>()
        var last = ""
        for (m in rows) {
            if (m.at > 0L) {
                val k = key(m.at)
                if (k != last) {
                    last = k
                    out.add(UiItem.Day(label(m.at, now), k))
                }
            }
            if (m.role == "user") out.add(UiItem.User(m.content, at = m.at)) else out.add(UiItem.Agent(m.content, at = m.at))
        }
        return out
    }

    fun todayHeaderIfNeeded(items: List<UiItem>, now: Long = System.currentTimeMillis()): UiItem.Day? {
        val k = key(now)
        val lastDay = items.lastOrNull { it is UiItem.Day } as? UiItem.Day
        if (lastDay != null && lastDay.key == k) return null
        return UiItem.Day(label(now, now), k)
    }
}
