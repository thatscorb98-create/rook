package com.corbin.pocketagent

import org.json.JSONArray
import org.json.JSONObject
import java.util.Calendar
import java.util.Locale

/**
 * Piece 56: Local Reach Workshop weekly money review.
 * Every number comes from the real LRW event log and deal/invoice rows.
 * Same rules, numbers and words as desktop lrw-weekly.js.
 */
object LrwWeekly {
    const val DAY_MS = 24L * 60L * 60L * 1000L
    const val TABLE_WEEKS = 8
    const val UNPAID_DAYS = 14L
    const val NO_CONTACT_DAYS = 7L
    const val NO_ACTIVITY = "No activity recorded this week."
    const val NOTHING_NEEDED = "Nothing needs you this week."
    const val NOT_ENOUGH = "Not enough data yet"
    private val MONTHS = arrayOf("Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec")
    val FULL_MONTHS = arrayOf("January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December")
    val SEND_KINDS = listOf("message_sent", "email_sent", "follow_up_sent")
    private val CONTACT_KINDS = listOf("email_sent", "message_sent", "follow_up_sent", "call_made", "visit_made", "meeting_booked", "reply_received")

    fun clean(v: String?, max: Int = 300): String = (v ?: "").replace(Regex("\\s+"), " ").trim().take(max)
    fun num(v: Long): Long = v.coerceAtLeast(0L)
    fun money(cents: Long): String = "$" + String.format(Locale.US, "%.2f", num(cents) / 100.0)
    fun plural(n: Int, one: String, many: String): String = if (n == 1) one else many
    fun plural(n: Long, one: String, many: String): String = if (n == 1L) one else many
    private fun pad2(n: Int): String = if (n < 10) "0$n" else "$n"
    fun slug(s: String?): String {
        val t = (s ?: "").lowercase(Locale.US).replace(Regex("[^a-z0-9]+"), "-").trim('-').take(40)
        return t.ifBlank { "lead" }
    }

    fun startOfWeekLocal(ts: Long): Long {
        val cal = Calendar.getInstance()
        cal.timeInMillis = ts
        cal.set(Calendar.HOUR_OF_DAY, 0); cal.set(Calendar.MINUTE, 0); cal.set(Calendar.SECOND, 0); cal.set(Calendar.MILLISECOND, 0)
        val dow = cal.get(Calendar.DAY_OF_WEEK) // Sunday=1, Monday=2
        val diff = (dow + 5) % 7
        cal.add(Calendar.DAY_OF_MONTH, -diff)
        cal.set(Calendar.HOUR_OF_DAY, 0); cal.set(Calendar.MINUTE, 0); cal.set(Calendar.SECOND, 0); cal.set(Calendar.MILLISECOND, 0)
        return cal.timeInMillis
    }

    fun addDaysLocal(ts: Long, days: Int): Long {
        val cal = Calendar.getInstance()
        cal.timeInMillis = ts
        cal.add(Calendar.DAY_OF_MONTH, days)
        return cal.timeInMillis
    }

    fun weekStartForOffset(now: Long, offsetWeeks: Int = 0): Long = addDaysLocal(startOfWeekLocal(now), offsetWeeks * 7)

    fun startOfMonthLocal(ts: Long): Long {
        val cal = Calendar.getInstance().apply { timeInMillis = ts }
        cal.set(Calendar.DAY_OF_MONTH, 1)
        cal.set(Calendar.HOUR_OF_DAY, 0); cal.set(Calendar.MINUTE, 0); cal.set(Calendar.SECOND, 0); cal.set(Calendar.MILLISECOND, 0)
        return cal.timeInMillis
    }

    fun addMonthsLocal(ts: Long, months: Int): Long {
        val cal = Calendar.getInstance().apply { timeInMillis = ts }
        val day = cal.get(Calendar.DAY_OF_MONTH)
        cal.set(Calendar.DAY_OF_MONTH, 1)
        cal.add(Calendar.MONTH, months)
        val last = cal.getActualMaximum(Calendar.DAY_OF_MONTH)
        cal.set(Calendar.DAY_OF_MONTH, minOf(day, last))
        return cal.timeInMillis
    }

    fun monthStartForOffset(now: Long, offsetMonths: Int = 0): Long = addMonthsLocal(startOfMonthLocal(now), offsetMonths)

    fun monthKey(ts: Long): String {
        val cal = Calendar.getInstance().apply { timeInMillis = ts }
        return "${cal.get(Calendar.YEAR)}-${pad2(cal.get(Calendar.MONTH) + 1)}"
    }

    fun monthLabel(ts: Long): String {
        val cal = Calendar.getInstance().apply { timeInMillis = ts }
        return "${FULL_MONTHS[cal.get(Calendar.MONTH)]} ${cal.get(Calendar.YEAR)}"
    }

    fun monthShortLabel(ts: Long): String {
        val cal = Calendar.getInstance().apply { timeInMillis = ts }
        return "${MONTHS[cal.get(Calendar.MONTH)]} ${cal.get(Calendar.YEAR)}"
    }

    fun localDateKey(ts: Long): String {
        val cal = Calendar.getInstance().apply { timeInMillis = ts }
        return "${cal.get(Calendar.YEAR)}-${pad2(cal.get(Calendar.MONTH) + 1)}-${pad2(cal.get(Calendar.DAY_OF_MONTH))}"
    }

    fun weekLabel(start: Long): String {
        val s = Calendar.getInstance().apply { timeInMillis = start }
        val e = Calendar.getInstance().apply { timeInMillis = addDaysLocal(start, 6) }
        val sy = s.get(Calendar.YEAR); val ey = e.get(Calendar.YEAR)
        val sm = s.get(Calendar.MONTH); val em = e.get(Calendar.MONTH)
        if (sy != ey) return "${MONTHS[sm]} ${s.get(Calendar.DAY_OF_MONTH)}, $sy – ${MONTHS[em]} ${e.get(Calendar.DAY_OF_MONTH)}, $ey"
        if (sm != em) return "${MONTHS[sm]} ${s.get(Calendar.DAY_OF_MONTH)} – ${MONTHS[em]} ${e.get(Calendar.DAY_OF_MONTH)}, $sy"
        return "${MONTHS[sm]} ${s.get(Calendar.DAY_OF_MONTH)} – ${e.get(Calendar.DAY_OF_MONTH)}, $sy"
    }

    private fun eventsOf(ws: JSONObject): List<JSONObject> {
        val out = mutableListOf<JSONObject>()
        val arr = ws.optJSONArray("events") ?: return out
        for (i in 0 until arr.length()) arr.optJSONObject(i)?.let { out.add(it) }
        return out
    }

    fun countKind(evs: List<JSONObject>, kinds: List<String>): Int = evs.count { it.optString("kind") in kinds }

    fun sumAmount(evs: List<JSONObject>, kind: String): Long =
        evs.filter { it.optString("kind") == kind }.sumOf { it.optLong("amountCents", 0L).coerceAtLeast(0L) }

    fun dealValueForEvent(ws: JSONObject, e: JSONObject): Long {
        if (e.has("amountCents") && !e.isNull("amountCents")) return num(e.optLong("amountCents", 0L))
        val ref = e.optString("ref")
        val m = Regex("^deal:(.+):won$").find(ref)
        var deal = if (m != null) LrwDeals.findDeal(ws, m.groupValues[1]) else null
        if (deal == null && e.optString("name").isNotBlank()) deal = LrwDeals.findDeal(ws, e.optString("name"))
        return deal?.optLong("priceCents", 0L)?.coerceAtLeast(0L) ?: 0L
    }

    data class Totals(
        val hasActivity: Boolean,
        val eventCount: Int,
        val leadsFound: Int,
        val sent: Int,
        val replies: Int,
        val interestedReplies: Int,
        val callsVisits: Int,
        val dealsClosed: Int,
        val dealsValueCents: Long,
        val invoicesSent: Int,
        val paymentsReceived: Int,
        val invoicedCents: Long,
        val paidCents: Long
    )

    fun totals(ws: JSONObject, evs: List<JSONObject>): Totals {
        val leadsFound = countKind(evs, listOf("lead_found"))
        val sent = countKind(evs, SEND_KINDS)
        val replies = countKind(evs, listOf("reply_received"))
        val interested = evs.count { it.optString("kind") == "reply_received" && it.optString("sorter") == "interested" }
        val callsVisits = countKind(evs, listOf("call_made", "visit_made"))
        val dealEvents = evs.filter { it.optString("kind") == "deal_won" }
        val dealsClosed = dealEvents.size
        val dealsValue = dealEvents.sumOf { dealValueForEvent(ws, it) }
        val invoiceEvents = evs.filter { it.optString("kind") == "invoice_sent" }
        val paidEvents = evs.filter { it.optString("kind") == "invoice_paid" }
        return Totals(
            hasActivity = evs.isNotEmpty(), eventCount = evs.size,
            leadsFound = leadsFound, sent = sent, replies = replies, interestedReplies = interested,
            callsVisits = callsVisits, dealsClosed = dealsClosed, dealsValueCents = dealsValue,
            invoicesSent = invoiceEvents.size, paymentsReceived = paidEvents.size,
            invoicedCents = sumAmount(evs, "invoice_sent"), paidCents = sumAmount(evs, "invoice_paid")
        )
    }

    fun changeText(cur: Int, prev: Int): String {
        val diff = cur - prev
        return if (diff > 0) "+$diff" else if (diff < 0) diff.toString() else "same"
    }

    fun rateCard(key: String, title: String, numerator: Int, denominator: Int, one: String, many: String, missing: String): JSONObject {
        if (denominator <= 0) {
            return JSONObject().put("key", key).put("title", title).put("value", "—").put("pct", JSONObject.NULL)
                .put("counts", "").put("sub", "$NOT_ENOUGH — $missing.").put("reason", missing)
        }
        val pct = Math.round(numerator * 100.0 / denominator.toDouble()).toInt()
        val unit = if (denominator == 1) one else many
        val counts = "$numerator of $denominator $unit"
        return JSONObject().put("key", key).put("title", title).put("value", "$pct%").put("pct", pct)
            .put("counts", counts).put("sub", counts).put("reason", "")
    }

    fun moneyRows(cur: Totals, unpaidCents: Long, unpaidCount: Int, period: String = "week"): List<JSONObject> {
        val word = if (period == "month") "month" else "week"
        return listOf(
            card("invoiced", "Invoiced this $word", money(cur.invoicedCents), if (cur.invoicesSent > 0) "${cur.invoicesSent} ${plural(cur.invoicesSent, "invoice", "invoices")} sent" else "No invoices sent"),
            card("paid", "Paid this $word", money(cur.paidCents), if (cur.paymentsReceived > 0) "${cur.paymentsReceived} ${plural(cur.paymentsReceived, "payment", "payments")} received" else "No payments received"),
            card("unpaid", "Still unpaid", money(unpaidCents), "All open invoices · $unpaidCount open"),
            card("deals", "Deals closed this $word", money(cur.dealsValueCents), if (cur.dealsClosed > 0) "${cur.dealsClosed} ${plural(cur.dealsClosed, "deal", "deals")} closed" else "No deals closed"),
            card("average", "Average deal value", if (cur.dealsClosed > 0) money(Math.round(cur.dealsValueCents.toDouble() / cur.dealsClosed)) else NOT_ENOUGH, if (cur.dealsClosed > 0) "From ${cur.dealsClosed} closed ${plural(cur.dealsClosed, "deal", "deals")}" else "No closed deals this $word.")
        )
    }

    fun workRows(cur: Totals, prev: Totals): List<JSONObject> = listOf(
        workCard("leads", "Leads found", cur.leadsFound, changeText(cur.leadsFound, prev.leadsFound)),
        workCard("sent", "Emails or drafts sent", cur.sent, changeText(cur.sent, prev.sent)),
        workCard("replies", "Replies", cur.replies, changeText(cur.replies, prev.replies)),
        workCard("interested", "Interested replies", cur.interestedReplies, changeText(cur.interestedReplies, prev.interestedReplies)),
        workCard("calls_visits", "Calls and visits logged", cur.callsVisits, changeText(cur.callsVisits, prev.callsVisits))
    )

    fun rateRows(cur: Totals): List<JSONObject> = listOf(
        rateCard("reply_rate", "Reply rate", cur.replies, cur.sent, "sent", "sent", "no emails or drafts sent yet"),
        rateCard("interested_rate", "Interested rate of replies", cur.interestedReplies, cur.replies, "reply", "replies", "no replies yet"),
        rateCard("close_rate", "Close rate", cur.dealsClosed, cur.replies, "reply", "replies", "no replies yet"),
        rateCard("lead_conversion", "Lead to closed deal", cur.dealsClosed, cur.leadsFound, "lead", "leads", "no leads yet")
    )

    fun summarySentence(t: Totals): String {
        if (!t.hasActivity) return NO_ACTIVITY
        return "${t.leadsFound} ${plural(t.leadsFound, "new lead", "new leads")}, " +
            "${t.replies} ${plural(t.replies, "reply", "replies")}, " +
            "${t.dealsClosed} ${plural(t.dealsClosed, "deal closed", "deals closed")}, " +
            "${money(t.invoicedCents)} invoiced, ${money(t.paidCents)} paid."
    }

    fun ageWords(ms: Long): String {
        val days = (ms.coerceAtLeast(0L) / DAY_MS).toInt()
        if (days < 1) return "less than a day"
        return "$days ${plural(days, "day", "days")}"
    }

    fun needsWork(ws: JSONObject, now: Long): JSONArray {
        val items = JSONArray()
        val leads = ws.optJSONArray("leads") ?: JSONArray()
        val deals = ws.optJSONArray("deals") ?: JSONArray()
        val evs = eventsOf(ws)
        val drafts = ws.optJSONArray("drafts") ?: JSONArray()

        // 1. Unpaid invoices past 14 days.
        for (u in LrwDeals.unpaidList(ws, now)) {
            val ageDays = ((now - LrwDeals.unpaidSince(u)).coerceAtLeast(0L)) / DAY_MS
            if (ageDays > UNPAID_DAYS) {
                items.put(JSONObject()
                    .put("kind", "unpaid")
                    .put("name", clean(u.optString("lead"), 140))
                    .put("detail", "${money(u.optLong("priceCents", 0L))} · ${LrwDeals.unpaidAgeLine(u, now)}")
                    .put("button", "Open invoice")
                    .put("target", "unpaid:" + slug(u.optString("lead"))))
            }
        }

        // 2. Open deals with no contact in 7 days.
        for (i in 0 until deals.length()) {
            val d = deals.optJSONObject(i) ?: continue
            val status = d.optString("status")
            if (status == LrwDeals.STATUS_PAID || status == LrwDeals.STATUS_LOST) continue
            val lead = LrwDeals.findLead(ws, d.optString("leadId").ifBlank { d.optString("lead") })
            var last = 0L
            if (lead != null) {
                last = LrwPipeline.rowFor(ws, lead, now).optLong("lastContactAt", 0L)
            } else {
                val name = clean(d.optString("lead"), 160).lowercase(Locale.US)
                for (e in evs) {
                    if (clean(e.optString("name"), 160).lowercase(Locale.US) == name && e.optString("kind") in CONTACT_KINDS) {
                        last = maxOf(last, e.optLong("at", 0L))
                    }
                }
                last = maxOf(last, d.optLong("wonAt", 0L), d.optLong("invoiceSentAt", 0L))
            }
            if (last > 0L && now - last >= NO_CONTACT_DAYS * DAY_MS) {
                val days = ((now - last) / DAY_MS).toInt()
                items.put(JSONObject()
                    .put("kind", "no_contact")
                    .put("name", clean(d.optString("lead"), 140))
                    .put("detail", "${money(d.optLong("priceCents", 0L))} · No contact for $days ${plural(days, "day", "days")}")
                    .put("button", "Open deal")
                    .put("target", "deal:" + slug(d.optString("lead"))))
            }
        }

        // 3. Leads with a follow-up step due and not sent.
        for (i in 0 until leads.length()) {
            val lead = leads.optJSONObject(i) ?: continue
            if (!LrwOutreach.isDue(lead, now)) continue
            val due = lead.optLong("nextFollowUpAt", 0L)
            val sentAfter = LrwPipeline.leadEvents(ws, lead).any { it.optString("kind") == "follow_up_sent" && it.optLong("at", 0L) >= due }
            if (sentAfter) continue
            val days = ((now - due).coerceAtLeast(0L) / DAY_MS).toInt()
            val detail = if (days < 1) "Follow-up due today" else "Follow-up due for $days ${plural(days, "day", "days")}"
            items.put(JSONObject()
                .put("kind", "followup")
                .put("name", clean(lead.optString("name"), 140))
                .put("detail", detail)
                .put("button", "Open lead")
                .put("target", "lead:" + LrwDeals.leadKey(lead)))
        }

        // 4. Approved drafts not sent.
        for (i in 0 until drafts.length()) {
            val d = drafts.optJSONObject(i) ?: continue
            val status = clean(d.optString("status", "pending"), 30).lowercase(Locale.US)
            if (status == "sent" || status !in listOf("pending", "approved", "ready_to_contact", "blocked")) continue
            val created = d.optLong("createdAt", 0L)
            val age = if (created > 0L) "Waiting ${ageWords(now - created)}" else ""
            val detail = listOf("Draft not sent", age, if (d.optString("subject").isNotBlank()) clean(d.optString("subject"), 80) else "").filter { it.isNotBlank() }.joinToString(" · ")
            items.put(JSONObject()
                .put("kind", "draft")
                .put("name", clean(d.optString("lead").ifBlank { d.optString("to").ifBlank { "Draft" } }, 140))
                .put("detail", detail)
                .put("button", "Open draft")
                .put("target", "draft:" + clean(d.optString("id"), 80)))
        }
        return items
    }

    private fun reportTotals(t: Totals): JSONObject = JSONObject()
        .put("hasActivity", t.hasActivity).put("eventCount", t.eventCount)
        .put("leadsFound", t.leadsFound).put("sent", t.sent).put("replies", t.replies)
        .put("interestedReplies", t.interestedReplies).put("callsVisits", t.callsVisits)
        .put("dealsClosed", t.dealsClosed).put("dealsValueCents", t.dealsValueCents)
        .put("invoicesSent", t.invoicesSent).put("paymentsReceived", t.paymentsReceived)
        .put("invoicedCents", t.invoicedCents).put("paidCents", t.paidCents)

    private fun card(key: String, title: String, value: String, sub: String): JSONObject =
        JSONObject().put("key", key).put("title", title).put("value", value).put("sub", sub)

    private fun workCard(key: String, title: String, value: Int, change: String): JSONObject =
        JSONObject().put("key", key).put("title", title).put("value", value.toString()).put("change", change)

    private fun arrayOfStrings(list: List<String>): JSONArray = JSONArray().apply { list.forEach { put(it) } }
    private fun arrayOfObjects(list: List<JSONObject>): JSONArray = JSONArray().apply { list.forEach { put(it) } }

    fun copyLines(r: JSONObject): List<String> {
        val lines = mutableListOf<String>()
        val week = r.getJSONObject("week")
        lines.add("Local Reach Workshop weekly review")
        lines.add(week.optString("label"))
        lines.add(r.optString("summary"))
        lines.add("")
        lines.add("Money")
        val money = r.optJSONArray("money") ?: JSONArray()
        for (i in 0 until money.length()) {
            val c = money.optJSONObject(i) ?: continue
            val sub = c.optString("sub")
            lines.add("${c.optString("title")}: ${c.optString("value")}${if (sub.isNotBlank()) " — $sub" else ""}")
        }
        lines.add("")
        lines.add("Work")
        val work = r.optJSONArray("work") ?: JSONArray()
        for (i in 0 until work.length()) {
            val c = work.optJSONObject(i) ?: continue
            lines.add("${c.optString("title")}: ${c.optString("value")} (${c.optString("change")} from last week)")
        }
        lines.add("")
        lines.add("Rates")
        val rates = r.optJSONArray("rates") ?: JSONArray()
        for (i in 0 until rates.length()) {
            val c = rates.optJSONObject(i) ?: continue
            lines.add("${c.optString("title")}: ${c.optString("value")} — ${c.optString("sub")}")
        }
        lines.add("")
        lines.add("Week by week")
        val table = r.optJSONArray("table") ?: JSONArray()
        for (i in 0 until table.length()) {
            val row = table.optJSONObject(i) ?: continue
            val leads = row.optInt("leads", 0); val sent = row.optInt("sent", 0); val replies = row.optInt("replies", 0); val deals = row.optInt("dealsClosed", 0)
            lines.add("${row.optString("label")}: $leads ${plural(leads, "lead", "leads")}, $sent sent, $replies ${plural(replies, "reply", "replies")}, $deals ${plural(deals, "deal closed", "deals closed")}, ${money(row.optLong("invoicedCents", 0L))} invoiced, ${money(row.optLong("paidCents", 0L))} paid")
        }
        lines.add("")
        lines.add("What needs you this week")
        val needs = r.optJSONArray("needs") ?: JSONArray()
        if (needs.length() == 0) lines.add(NOTHING_NEEDED)
        else for (i in 0 until needs.length()) {
            val n = needs.optJSONObject(i) ?: continue
            lines.add("- ${n.optString("name")}: ${n.optString("detail")}")
        }
        return lines
    }

    private fun mdCell(v: String?): String = clean(v, 300).replace("|", "\\|")

    fun markdown(r: JSONObject): String {
        val lines = mutableListOf<String>()
        val week = r.getJSONObject("week")
        lines.add("# Local Reach Workshop weekly review")
        lines.add("")
        lines.add("**${week.optString("label")}**")
        lines.add("")
        lines.add(r.optString("summary"))
        lines.add("")
        lines.add("## Money")
        lines.add("")
        val money = r.optJSONArray("money") ?: JSONArray()
        for (i in 0 until money.length()) {
            val c = money.optJSONObject(i) ?: continue
            val sub = c.optString("sub")
            lines.add("- **${c.optString("title")}:** ${c.optString("value")}${if (sub.isNotBlank()) " — $sub" else ""}")
        }
        lines.add(""); lines.add("## Work"); lines.add("")
        val work = r.optJSONArray("work") ?: JSONArray()
        for (i in 0 until work.length()) {
            val c = work.optJSONObject(i) ?: continue
            lines.add("- **${c.optString("title")}:** ${c.optString("value")} (${c.optString("change")} from last week)")
        }
        lines.add(""); lines.add("## Rates"); lines.add("")
        val rates = r.optJSONArray("rates") ?: JSONArray()
        for (i in 0 until rates.length()) {
            val c = rates.optJSONObject(i) ?: continue
            lines.add("- **${c.optString("title")}:** ${c.optString("value")} — ${c.optString("sub")}")
        }
        lines.add(""); lines.add("## Week by week"); lines.add("")
        lines.add("| Week | Leads | Sent | Replies | Deals closed | Invoiced | Paid |")
        lines.add("| --- | --- | --- | --- | --- | --- | --- |")
        val table = r.optJSONArray("table") ?: JSONArray()
        for (i in 0 until table.length()) {
            val row = table.optJSONObject(i) ?: continue
            lines.add("| ${mdCell(row.optString("label"))} | ${row.optInt("leads", 0)} | ${row.optInt("sent", 0)} | ${row.optInt("replies", 0)} | ${row.optInt("dealsClosed", 0)} | ${money(row.optLong("invoicedCents", 0L))} | ${money(row.optLong("paidCents", 0L))} |")
        }
        lines.add(""); lines.add("## What needs you this week"); lines.add("")
        val needs = r.optJSONArray("needs") ?: JSONArray()
        if (needs.length() == 0) lines.add(NOTHING_NEEDED)
        else for (i in 0 until needs.length()) {
            val n = needs.optJSONObject(i) ?: continue
            lines.add("- **${mdCell(n.optString("name"))}:** ${mdCell(n.optString("detail"))}")
        }
        lines.add("")
        return lines.joinToString("\n")
    }

    /** Computes the weekly review for one local Monday-to-Sunday week. */
    fun review(rawWorkspace: JSONObject, now: Long = System.currentTimeMillis(), offsetWeeks: Int = 0): JSONObject {
        val w = LrwRules.parse(rawWorkspace.toString(), now)
        val allEvents = eventsOf(w)
        val start = weekStartForOffset(now, offsetWeeks)
        val end = addDaysLocal(start, 7)
        val curEvents = allEvents.filter { it.optLong("at", 0L) >= start && it.optLong("at", 0L) < end }
        val prevStart = addDaysLocal(start, -7)
        val prevEvents = allEvents.filter { it.optLong("at", 0L) >= prevStart && it.optLong("at", 0L) < start }
        val cur = totals(w, curEvents)
        val prev = totals(w, prevEvents)
        val unpaidRows = LrwDeals.unpaidList(w, now)
        val unpaidCents = unpaidRows.sumOf { it.optLong("priceCents", 0L).coerceAtLeast(0L) }

        val moneyRows = moneyRows(cur, unpaidCents, unpaidRows.size, "week")
        val workRows = workRows(cur, prev)
        val rateRows = rateRows(cur)
        val currentWeekStart = startOfWeekLocal(now)
        val table = mutableListOf<JSONObject>()
        for (i in 0 until TABLE_WEEKS) {
            val rowStart = addDaysLocal(currentWeekStart, -i * 7)
            val rowEnd = addDaysLocal(rowStart, 7)
            val rowEvents = allEvents.filter { it.optLong("at", 0L) >= rowStart && it.optLong("at", 0L) < rowEnd }
            val t = totals(w, rowEvents)
            table.add(JSONObject()
                .put("weekStart", rowStart).put("key", localDateKey(rowStart)).put("label", weekLabel(rowStart))
                .put("isCurrent", i == 0).put("leads", t.leadsFound).put("sent", t.sent).put("replies", t.replies)
                .put("dealsClosed", t.dealsClosed).put("invoicedCents", t.invoicedCents).put("paidCents", t.paidCents))
        }
        val needs = needsWork(w, now)
        val summary = summarySentence(cur)
        val label = weekLabel(start)
        val result = JSONObject()
            .put("generatedAt", now)
            .put("offsetWeeks", offsetWeeks)
            .put("isCurrentWeek", offsetWeeks == 0)
            .put("week", JSONObject().put("start", start).put("end", end).put("offsetWeeks", offsetWeeks)
                .put("isCurrentWeek", offsetWeeks == 0).put("label", label).put("key", localDateKey(start)))
            .put("empty", !cur.hasActivity)
            .put("emptyLine", if (cur.hasActivity) "" else NO_ACTIVITY)
            .put("summary", summary)
            .put("totals", reportTotals(cur))
            .put("previousTotals", reportTotals(prev))
            .put("money", arrayOfObjects(moneyRows))
            .put("work", arrayOfObjects(workRows))
            .put("rates", arrayOfObjects(rateRows))
            .put("table", arrayOfObjects(table))
            .put("needs", needs)
            .put("needsEmptyLine", if (needs.length() == 0) NOTHING_NEEDED else "")
            .put("fileName", "lrw-week-${localDateKey(start)}.md")
        result.put("copyText", copyLines(result).joinToString("\n"))
        result.put("markdown", markdown(result))
        return result
    }
}
