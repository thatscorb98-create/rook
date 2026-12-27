package com.corbin.pocketagent

import org.json.JSONArray
import org.json.JSONObject
import java.util.Calendar
import java.util.Locale
import java.util.TimeZone

/**
 * Piece 50: Local Reach Workshop event log.
 * One row per real LRW action. Stored in workspace.events, mirrored to SQLite on phone and synced
 * through the existing lrw-workspace record. Older workspaces have no events and keep working.
 */
object LrwEvents {
    const val EMPTY_LINE = "No LRW activity yet. Run something and it will show here."
    const val MAX = 5000
    val KINDS = listOf(
        "lead_found", "site_checked", "demo_built", "demo_sent", "draft_written", "message_sent", "email_sent",
        "reply_received", "follow_up_sent", "follow_up_scheduled", "follow_up_stopped", "call_made", "visit_made", "meeting_booked", "deal_won", "deal_lost",
        "invoice_sent", "invoice_paid", "run_ok", "run_failed"
    )
    val SORTERS = listOf("interested", "not_now", "no", "unclear")

    private fun clean(v: String?, max: Int): String = (v ?: "").replace(Regex("\\s+"), " ").trim().take(max)

    private fun amountOf(raw: JSONObject): Long? {
        if (!raw.has("amountCents") || raw.isNull("amountCents")) return null
        return try {
            val n = raw.optLong("amountCents", -1L)
            if (n < 0L) null else n
        } catch (e: Exception) { null }
    }

    /** Keeps valid event rows only and drops broken or unknown rows. */
    fun normalize(raw: JSONArray?): JSONArray {
        val out = JSONArray()
        if (raw == null) return out
        val seen = HashSet<String>()
        for (i in 0 until raw.length()) {
            val x = raw.optJSONObject(i) ?: continue
            val kind = x.optString("kind").trim()
            if (kind !in KINDS) continue
            val at = x.optLong("at", 0L)
            if (at <= 0L) continue
            val id = clean(x.optString("id", "ev-$at-${out.length() + 1}"), 80)
            if (!seen.add(id)) continue
            var sorter = x.optString("sorter").trim().lowercase(Locale.US)
            if (kind != "reply_received" || sorter !in SORTERS) sorter = ""
            val outcome = clean(x.optString("outcome", if (kind == "run_failed") "failed" else "ok"), 60)
            out.put(JSONObject()
                .put("id", id)
                .put("at", at)
                .put("bot", clean(x.optString("bot", "Rook"), 60).ifBlank { "Rook" })
                .put("name", clean(x.optString("name"), 160))
                .put("kind", kind)
                .put("outcome", outcome.ifBlank { if (kind == "run_failed") "failed" else "ok" })
                .put("amountCents", amountOf(x) ?: JSONObject.NULL)
                .put("sorter", sorter)
                .put("ref", clean(x.optString("ref"), 200))
                .put("note", clean(x.optString("note"), 300)))
        }
        if (out.length() <= MAX) return out
        val cut = JSONArray()
        for (i in out.length() - MAX until out.length()) cut.put(out.get(i))
        return cut
    }

    fun hasRef(ws: JSONObject, ref: String): Boolean {
        if (ref.isBlank()) return false
        val events = ws.optJSONArray("events") ?: return false
        for (i in 0 until events.length()) if (events.optJSONObject(i)?.optString("ref") == ref) return true
        return false
    }

    /** Adds one real event to the workspace. A repeated ref is returned without a second row. */
    fun add(
        ws: JSONObject,
        name: String,
        kind: String,
        outcome: String = "ok",
        amountCents: Long? = null,
        sorter: String = "",
        bot: String = "Rook",
        ref: String = "",
        now: Long = System.currentTimeMillis(),
        id: String = "",
        note: String = ""
    ): JSONObject? {
        if (kind !in KINDS) return null
        val events = normalize(ws.optJSONArray("events"))
        ws.put("events", events)
        val cleanRef = clean(ref, 200)
        if (cleanRef.isNotBlank()) {
            for (i in 0 until events.length()) {
                val old = events.optJSONObject(i) ?: continue
                if (old.optString("ref") == cleanRef) return old
            }
        }
        val at = if (now > 0L) now else System.currentTimeMillis()
        val cleanSorter = if (kind == "reply_received") sorter.trim().lowercase(Locale.US).let { if (it in SORTERS) it else "" } else ""
        val event = JSONObject()
            .put("id", clean(id, 80).ifBlank { "ev-$at-${events.length() + 1}" })
            .put("at", at)
            .put("bot", clean(bot, 60).ifBlank { "Rook" })
            .put("name", clean(name, 160))
            .put("kind", kind)
            .put("outcome", clean(outcome, 60).ifBlank { if (kind == "run_failed") "failed" else "ok" })
            .put("amountCents", amountCents?.coerceAtLeast(0L) ?: JSONObject.NULL)
            .put("sorter", cleanSorter)
            .put("ref", cleanRef)
            .put("note", clean(note, 300))
        events.put(event)
        if (events.length() > MAX) {
            val cut = JSONArray()
            for (i in events.length() - MAX until events.length()) cut.put(events.get(i))
            ws.put("events", cut)
        }
        return event
    }
}

/** Piece 50 dashboard rules. Every number comes from the event log only. Same output as desktop. */
object LrwMetricsRules {
    private const val DAY = 24L * 60L * 60L * 1000L
    private val MONTHS = arrayOf("Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec")
    private val utc: TimeZone = TimeZone.getTimeZone("UTC")
    val PERIODS = listOf(
        Triple("today", "Today", 1),
        Triple("7d", "7 days", 7),
        Triple("30d", "30 days", 30),
        Triple("90d", "90 days", 90)
    )

    private fun period(key: String): Triple<String, String, Int> = PERIODS.firstOrNull { it.first == key } ?: PERIODS[1]

    private fun utcDayStart(ts: Long): Long {
        val cal = Calendar.getInstance(utc).apply {
            timeInMillis = ts
            set(Calendar.HOUR_OF_DAY, 0); set(Calendar.MINUTE, 0); set(Calendar.SECOND, 0); set(Calendar.MILLISECOND, 0)
        }
        return cal.timeInMillis
    }

    private fun dayLabel(ts: Long): String {
        val cal = Calendar.getInstance(utc).apply { timeInMillis = ts }
        return "${MONTHS[cal.get(Calendar.MONTH)]} ${cal.get(Calendar.DAY_OF_MONTH)}"
    }

    private fun sumAmount(events: List<JSONObject>, kind: String): Long {
        var total = 0L
        for (e in events) if (e.optString("kind") == kind) total += e.optLong("amountCents", 0L).coerceAtLeast(0L)
        return total
    }

    private fun count(events: List<JSONObject>, kinds: List<String>): Int =
        events.count { it.optString("kind") in kinds }

    private fun pct(num: Int, den: Int, reason: String): JSONObject =
        if (den <= 0) JSONObject().put("pct", JSONObject.NULL).put("reason", reason)
        else JSONObject().put("pct", Math.round(num * 100.0 / den.toDouble()).toInt()).put("reason", "")

    private fun changeLine(curr: Int, prev: Int): String = when {
        curr == 0 && prev == 0 -> "No LRW actions this period or the period before."
        prev == 0 -> "Up from no LRW actions in the period before: $curr now."
        curr == prev -> "Same number of LRW actions as the period before: $curr."
        curr > prev -> "More LRW actions than the period before: $curr now, $prev before."
        else -> "Fewer LRW actions than the period before: $curr now, $prev before."
    }

    private fun totals(events: List<JSONObject>): JSONObject {
        val leads = count(events, listOf("lead_found"))
        val demosSent = count(events, listOf("demo_sent"))
        val sent = count(events, listOf("message_sent", "email_sent", "follow_up_sent"))
        val replies = count(events, listOf("reply_received"))
        val interested = events.count { it.optString("kind") == "reply_received" && it.optString("sorter") == "interested" }
        val calls = count(events, listOf("call_made"))
        val visits = count(events, listOf("visit_made"))
        val dealsWon = count(events, listOf("deal_won"))
        val dealsLost = count(events, listOf("deal_lost"))
        val invoiced = sumAmount(events, "invoice_sent")
        val paid = sumAmount(events, "invoice_paid")
        val top = JSONObject()
            .put("leadsFound", leads)
            .put("demosSent", demosSent)
            .put("messagesAndEmailsSent", sent)
            .put("replies", replies)
            .put("interestedReplies", interested)
            .put("calls", calls)
            .put("visits", visits)
            .put("dealsWon", dealsWon)
            .put("dealsLost", dealsLost)
            .put("dollarsInvoicedCents", invoiced)
            .put("dollarsPaidCents", paid)
        val rates = JSONObject()
            .put("replyRate", pct(replies, sent, "No messages sent yet."))
            .put("interestedRate", pct(interested, replies, "No replies yet."))
            .put("closeRate", pct(dealsWon, demosSent, "No demos sent yet."))
            .put("dollarsPerLeadCents", if (leads > 0) Math.round(paid.toDouble() / leads.toDouble()) else JSONObject.NULL)
            .put("dollarsPerLeadReason", if (leads > 0) "" else "No leads found yet.")
        return JSONObject().put("top", top).put("rates", rates).put("actionCount", events.size)
    }

    private fun graphs(periodEvents: List<JSONObject>, start: Long, days: Int): JSONArray {
        val labels = JSONArray()
        for (i in 0 until days) labels.put(dayLabel(start + i * DAY))
        val bucket = Array(days) { LongArray(10) }
        for (e in periodEvents) {
            var idx = ((e.optLong("at") - start) / DAY).toInt()
            if (idx < 0) idx = 0
            if (idx >= days) idx = days - 1
            val b = bucket[idx]
            when (e.optString("kind")) {
                "lead_found" -> b[0] += 1
                "demo_sent" -> b[1] += 1
                "message_sent", "email_sent", "follow_up_sent" -> b[2] += 1
                "reply_received" -> { b[3] += 1; if (e.optString("sorter") == "interested") b[4] += 1 }
                "deal_won" -> b[5] += 1
                "invoice_paid" -> b[6] += e.optLong("amountCents", 0L).coerceAtLeast(0L)
                "run_ok" -> b[7] += 1
                "run_failed" -> b[8] += 1
                "invoice_sent" -> b[9] += e.optLong("amountCents", 0L).coerceAtLeast(0L)
            }
        }
        fun col(i: Int): JSONArray {
            val a = JSONArray()
            var total = 0L
            for (b in bucket) { a.put(b[i]); total += b[i] }
            return a
        }
        fun series(key: String, label: String, i: Int, money: Boolean = false): JSONObject {
            val values = col(i)
            var total = 0L
            for (j in 0 until values.length()) total += values.optLong(j)
            return JSONObject().put("key", key).put("label", label).put("values", values).put("total", total).put("money", money)
        }
        fun graph(key: String, title: String, vararg s: JSONObject): JSONObject =
            JSONObject().put("key", key).put("title", title).put("days", days).put("labels", labels).put("series", JSONArray().apply { s.forEach { put(it) } })
        return JSONArray()
            .put(graph("leads", "Leads found over time", series("leads_found", "Leads found", 0)))
            .put(graph("demos_messages", "Demos and messages sent over time",
                series("demo_sent", "Demos sent", 1), series("messages_sent", "Messages and emails sent", 2)))
            .put(graph("replies", "Replies and interested replies over time",
                series("replies", "Replies", 3), series("interested", "Interested replies", 4)))
            .put(graph("deals_dollars", "Deals and dollars over time",
                series("deals_won", "Deals won", 5), series("dollars_paid", "Dollars paid", 6, true)))
            .put(graph("runs", "Runs ok against runs failed",
                series("run_ok", "Runs ok", 7), series("run_failed", "Runs failed", 8)))
    }

    fun compute(ws: JSONObject, periodKey: String = "7d", now: Long = System.currentTimeMillis()): JSONObject {
        val events = mutableListOf<JSONObject>()
        val raw = LrwEvents.normalize(ws.optJSONArray("events"))
        for (i in 0 until raw.length()) raw.optJSONObject(i)?.let { events.add(it) }
        val p = period(periodKey)
        val days = p.third
        val todayStart = utcDayStart(now)
        val start = todayStart - (days - 1) * DAY
        val prevStart = start - days * DAY
        val current = events.filter { val at = it.optLong("at"); at >= start && at <= now }
        val previous = events.filter { val at = it.optLong("at"); at >= prevStart && at < start }
        val cur = totals(current)
        val prev = totals(previous)
        val periods = JSONArray()
        for (x in PERIODS) periods.put(JSONObject().put("key", x.first).put("label", x.second))
        return JSONObject()
            .put("generatedAt", now)
            .put("period", p.first)
            .put("periodLabel", p.second)
            .put("periods", periods)
            .put("eventsTotal", events.size)
            .put("empty", events.isEmpty())
            .put("emptyLine", LrwEvents.EMPTY_LINE)
            .put("periodEmpty", current.isEmpty())
            .put("top", cur.getJSONObject("top"))
            .put("rates", cur.getJSONObject("rates"))
            .put("change", changeLine(cur.getInt("actionCount"), prev.getInt("actionCount")))
            .put("previousActions", prev.getInt("actionCount"))
            .put("currentActions", cur.getInt("actionCount"))
            .put("graphs", graphs(current, start, days))
    }

    fun moneyText(cents: Long): String = "$" + String.format(Locale.US, "%.2f", cents.coerceAtLeast(0L) / 100.0)
}
