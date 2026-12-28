package com.corbin.pocketagent

import org.json.JSONArray
import org.json.JSONObject
import java.text.Normalizer
import java.util.Calendar
import java.util.Locale

/**
 * Piece 58: Local Reach Workshop monthly client report.
 * Reuses the weekly review primitives and mirrors desktop lrw-monthly.js.
 */
object LrwMonthly {
    const val DAY_MS = LrwWeekly.DAY_MS
    const val STRIP_MONTHS = 6
    const val NO_ACTIVITY = "No activity recorded this month."
    const val NOTHING_DID = "Nothing recorded this month."
    const val NO_PIPELINE = "No pipeline leads at month end."
    const val NO_OPEN_DEALS = "No open deals at month end."
    const val NO_UNPAID = "No unpaid invoices at month end."

    private fun clean(v: String?, max: Int = 300): String = LrwWeekly.clean(v, max)
    private fun plural(n: Int, one: String, many: String): String = LrwWeekly.plural(n, one, many)
    private fun eventsOf(o: JSONObject): List<JSONObject> {
        val out = mutableListOf<JSONObject>()
        val arr = o.optJSONArray("events") ?: return out
        for (i in 0 until arr.length()) arr.optJSONObject(i)?.let { out.add(it) }
        return out
    }
    private fun objsOf(o: JSONObject, key: String): List<JSONObject> {
        val out = mutableListOf<JSONObject>()
        val arr = o.optJSONArray(key) ?: return out
        for (i in 0 until arr.length()) arr.optJSONObject(i)?.let { out.add(it) }
        return out
    }
    private fun arrObjs(list: List<JSONObject>): JSONArray = JSONArray().apply { list.forEach { put(it) } }
    private fun arrStrings(list: List<String>): JSONArray = JSONArray().apply { list.forEach { put(it) } }
    private fun copyObj(o: JSONObject): JSONObject = JSONObject(o.toString())

    fun clientNames(w: JSONObject): List<String> {
        val byKey = LinkedHashMap<String, String>()
        fun add(v: String?) {
            val name = clean(v, 140)
            if (name.isEmpty()) return
            val key = name.lowercase(Locale.US)
            if (!byKey.containsKey(key)) byKey[key] = name
        }
        for (e in eventsOf(w)) add(e.optString("name"))
        for (l in objsOf(w, "leads")) add(l.optString("name"))
        for (d in objsOf(w, "deals")) add(d.optString("lead"))
        for (d in objsOf(w, "drafts")) add(d.optString("lead"))
        return byKey.values.sortedBy { it.lowercase(Locale.US) }
    }

    fun safeClientSlug(name: String?): String {
        val base = clean(name, 140)
        val nfd = Normalizer.normalize(base, Normalizer.Form.NFD)
        val plain = nfd.replace(Regex("[\\u0300-\\u036f]"), "").lowercase(Locale.US)
        val s = plain.replace("&", " and ").replace("'", "").replace("’", "")
            .replace(Regex("[^a-z0-9]+"), "-").trim('-').take(40).trimEnd('-')
        return s.ifBlank { "client" }
    }

    fun reportFileName(client: String?, key: String): String = "lrw-report-${safeClientSlug(client)}-$key.md"

    private fun scopedWorkspace(w: JSONObject, client: String): JSONObject {
        val key = clean(client, 140).lowercase(Locale.US)
        fun match(v: String?): Boolean = key.isNotEmpty() && clean(v, 160).lowercase(Locale.US) == key
        val out = copyObj(w)
        out.put("events", arrObjs(eventsOf(w).filter { match(it.optString("name")) }))
        out.put("leads", arrObjs(objsOf(w, "leads").filter { match(it.optString("name")) }))
        out.put("deals", arrObjs(objsOf(w, "deals").filter { match(it.optString("lead")) }))
        out.put("drafts", arrObjs(objsOf(w, "drafts").filter { match(it.optString("lead")) }))
        out.put("demos", arrObjs(objsOf(w, "demos").filter { match(it.optString("lead")) }))
        return out
    }

    /** Real rows as they stood at the end of the chosen month. Future rows are left out. */
    fun asOfEnd(scope: JSONObject, end: Long): JSONObject {
        val events = eventsOf(scope).filter { it.optLong("at", 0L) > 0L && it.optLong("at", 0L) < end }
        val eventNames = events.map { clean(it.optString("name"), 160).lowercase(Locale.US) }.toSet()
        val leads = objsOf(scope, "leads").filter { l ->
            val found = l.optLong("foundAt", 0L)
            if (found > 0L) found < end else eventNames.contains(clean(l.optString("name"), 160).lowercase(Locale.US))
        }
        val deals = mutableListOf<JSONObject>()
        for (d0 in objsOf(scope, "deals")) {
            val won = d0.optLong("wonAt", 0L).coerceAtLeast(0L)
            val inv = d0.optLong("invoiceSentAt", 0L).coerceAtLeast(0L)
            val paid = d0.optLong("paidAt", 0L).coerceAtLeast(0L)
            val lost = d0.optLong("lostAt", 0L).coerceAtLeast(0L)
            val positives = listOf(won, inv, paid, lost).filter { it > 0L }
            if (positives.isNotEmpty() && positives.minOrNull()!! >= end) continue
            val d = copyObj(d0)
            if (paid >= end) { d.put("paidAt", 0L); d.put("paidCents", JSONObject.NULL) }
            if (lost >= end) d.put("lostAt", 0L)
            if (inv >= end) { d.put("invoiceSentAt", 0L); d.put("paymentLink", ""); d.put("paymentLinkId", "") }
            if (won > 0L && won < end) {
                if (paid > 0L && paid < end) { d.put("status", LrwDeals.STATUS_PAID); d.put("invoiceStatus", LrwDeals.INVOICE_PAID) }
                else if (lost > 0L && lost < end) {
                    d.put("status", LrwDeals.STATUS_LOST)
                    d.put("invoiceStatus", if (d0.optString("invoiceStatus") == LrwDeals.INVOICE_PAID) LrwDeals.INVOICE_PAID else LrwDeals.INVOICE_NONE)
                } else if (inv > 0L && inv < end) {
                    d.put("status", LrwDeals.STATUS_INVOICE_SENT)
                    d.put("invoiceStatus", if (d0.optString("invoiceStatus") == LrwDeals.INVOICE_EXPIRED) LrwDeals.INVOICE_EXPIRED else LrwDeals.INVOICE_UNPAID)
                } else { d.put("status", LrwDeals.STATUS_WON); d.put("invoiceStatus", LrwDeals.INVOICE_NONE) }
            }
            d.put("wonAt", if (won < end) won else 0L)
            d.put("invoiceSentAt", if (inv < end) inv else 0L)
            d.put("paidAt", if (paid < end) paid else 0L)
            d.put("lostAt", if (lost < end) lost else 0L)
            deals.add(d)
        }
        val drafts = mutableListOf<JSONObject>()
        for (d0 in objsOf(scope, "drafts")) {
            val created = d0.optLong("createdAt", 0L).coerceAtLeast(0L)
            if (created >= end) continue
            val status = clean(d0.optString("status", "pending"), 30).lowercase(Locale.US)
            val sentAt = d0.optLong("sentAt", 0L).coerceAtLeast(0L)
            val d = copyObj(d0)
            if (status == "sent") {
                if (sentAt > 0L && sentAt >= end) d.put("status", "pending")
                else continue
            }
            drafts.add(d)
        }
        val out = copyObj(scope)
        out.put("events", arrObjs(events))
        out.put("leads", arrObjs(leads))
        out.put("deals", arrObjs(deals))
        out.put("drafts", arrObjs(drafts))
        return out
    }

    private fun didLines(evs: List<JSONObject>): List<String> {
        val lines = mutableListOf<String>()
        fun count(kind: String): Int = evs.count { it.optString("kind") == kind }
        val leads = count("lead_found")
        if (leads > 0) lines.add("found $leads ${plural(leads, "shop", "shops")} with ${plural(leads, "a weak website", "weak websites")} in your area")
        val sent = LrwWeekly.countKind(evs, LrwWeekly.SEND_KINDS)
        if (sent > 0) lines.add("sent $sent approved ${plural(sent, "email", "emails")}")
        val calls = count("call_made")
        val visits = count("visit_made")
        if (calls > 0 && visits > 0) lines.add("logged $calls ${plural(calls, "call", "calls")} and $visits ${plural(visits, "visit", "visits")}")
        else if (calls > 0) lines.add("logged $calls ${plural(calls, "call", "calls")}")
        else if (visits > 0) lines.add("logged $visits ${plural(visits, "visit", "visits")}")
        val demos = count("demo_built")
        if (demos > 0) lines.add("built $demos demo ${plural(demos, "site", "sites")}")
        val checked = count("site_checked")
        if (checked > 0) lines.add("checked $checked ${plural(checked, "website", "websites")}")
        val demosSent = count("demo_sent")
        if (demosSent > 0) lines.add("shared $demosSent demo ${plural(demosSent, "site", "sites")}")
        val drafts = count("draft_written")
        if (drafts > 0) lines.add("wrote $drafts outreach ${plural(drafts, "draft", "drafts")}")
        val meetings = count("meeting_booked")
        if (meetings > 0) lines.add("booked $meetings ${plural(meetings, "meeting", "meetings")}")
        return lines
    }

    private fun rateSentence(rate: JSONObject, label: String): String {
        if (rate.isNull("pct")) return rate.optString("sub")
        return "$label ${rate.optString("value")} (${rate.optString("counts")})."
    }

    private fun resultRows(cur: LrwWeekly.Totals, rates: List<JSONObject>): List<JSONObject> {
        fun r(key: String): JSONObject = rates.firstOrNull { it.optString("key") == key }
            ?: JSONObject().put("value", "—").put("pct", JSONObject.NULL).put("counts", "").put("sub", LrwWeekly.NOT_ENOUGH)
        val reply = r("reply_rate")
        val interested = r("interested_rate")
        val close = r("close_rate")
        return listOf(
            JSONObject().put("key", "replies").put("title", "Replies").put("value", cur.replies.toString())
                .put("counts", reply.optString("counts").ifBlank { reply.optString("sub") })
                .put("sentence", "${cur.replies} ${plural(cur.replies, "reply", "replies")}. ${rateSentence(reply, "Reply rate")}"),
            JSONObject().put("key", "interested").put("title", "Interested replies").put("value", cur.interestedReplies.toString())
                .put("counts", interested.optString("counts").ifBlank { interested.optString("sub") })
                .put("sentence", "${cur.interestedReplies} interested ${plural(cur.interestedReplies, "reply", "replies")}. ${rateSentence(interested, "Interested rate of replies")}"),
            JSONObject().put("key", "deals").put("title", "Deals closed").put("value", cur.dealsClosed.toString())
                .put("counts", close.optString("counts").ifBlank { close.optString("sub") })
                .put("sentence", "${cur.dealsClosed} closed ${plural(cur.dealsClosed, "deal", "deals")}${if (cur.dealsClosed > 0) " for " + LrwWeekly.money(cur.dealsValueCents) else ""}. ${rateSentence(close, "Close rate")}"),
            JSONObject().put("key", "invoiced").put("title", "Dollars invoiced").put("value", LrwWeekly.money(cur.invoicedCents)).put("counts", cur.invoicesSent.toString())
                .put("sentence", if (cur.invoicesSent > 0) "${LrwWeekly.money(cur.invoicedCents)} invoiced across ${cur.invoicesSent} ${plural(cur.invoicesSent, "invoice", "invoices")}." else "No invoices were sent this month."),
            JSONObject().put("key", "paid").put("title", "Dollars paid").put("value", LrwWeekly.money(cur.paidCents)).put("counts", cur.paymentsReceived.toString())
                .put("sentence", if (cur.paymentsReceived > 0) "${LrwWeekly.money(cur.paidCents)} paid across ${cur.paymentsReceived} ${plural(cur.paymentsReceived, "payment", "payments")}." else "No payments were received this month.")
        )
    }

    private fun missingFor(cur: LrwWeekly.Totals, rates: List<JSONObject>, evs: List<JSONObject>, scope: JSONObject): List<JSONObject> {
        val missing = mutableListOf<JSONObject>()
        fun add(label: String, reason: String) {
            if (missing.none { it.optString("label") == label }) missing.add(JSONObject().put("label", label).put("reason", reason))
        }
        if (cur.dealsClosed == 0) add("average deal value", "no closed deals this month")
        for (r in rates) if (r.isNull("pct") && r.optString("reason").isNotBlank()) add(r.optString("title").lowercase(Locale.US), r.optString("reason"))
        val dealNames = mutableListOf<String>()
        for (e in evs) {
            if (e.optString("kind") != "deal_won") continue
            val hasAmount = e.has("amountCents") && !e.isNull("amountCents") && e.opt("amountCents") is Number
            val ref = e.optString("ref")
            val m = Regex("^deal:(.+):won$").find(ref)
            val deal = (if (m != null) LrwDeals.findDeal(scope, m.groupValues[1]) else null)
                ?: LrwDeals.findDeal(scope, e.optString("name"))
            if (!hasAmount && (deal == null || !deal.has("priceCents"))) dealNames.add(clean(e.optString("name"), 140).ifBlank { "a deal" })
        }
        if (dealNames.isNotEmpty()) add("deals closed value", "no amount recorded for " + dealNames.distinct().joinToString(", "))
        for (kind in listOf("invoice_sent", "invoice_paid")) {
            val bad = evs.any { it.optString("kind") == kind && (!it.has("amountCents") || it.isNull("amountCents")) }
            if (bad) add(if (kind == "invoice_sent") "dollars invoiced" else "dollars paid", "an amount is missing on a real row")
        }
        return missing
    }

    private fun monthStrip(scope: JSONObject, selectedStart: Long): List<JSONObject> {
        val rows = mutableListOf<JSONObject>()
        val events = eventsOf(scope)
        for (i in 0 until STRIP_MONTHS) {
            val start = LrwWeekly.addMonthsLocal(LrwWeekly.startOfMonthLocal(selectedStart), -i)
            val end = LrwWeekly.addMonthsLocal(start, 1)
            val evs = events.filter { it.optLong("at", 0L) >= start && it.optLong("at", 0L) < end }
            val t = LrwWeekly.totals(scope, evs)
            rows.add(JSONObject()
                .put("key", LrwWeekly.monthKey(start)).put("label", LrwWeekly.monthShortLabel(start))
                .put("isCurrent", i == 0).put("leads", t.leadsFound).put("replies", t.replies)
                .put("dealsClosed", t.dealsClosed).put("invoicedCents", t.invoicedCents).put("paidCents", t.paidCents))
        }
        return rows
    }

    private fun endingFor(asOf: JSONObject, endMs: Long): JSONObject {
        LrwDeals.ensureDeals(asOf)
        val leads = objsOf(asOf, "leads")
        val rows = leads.map { LrwPipeline.rowFor(asOf, it, endMs) }
        val pipeline = LrwPipeline.STAGES.map { s ->
            val hits = rows.filter { it.optJSONObject("stage")?.optString("key") == s.key }
            JSONObject().put("key", s.key).put("label", s.label).put("count", hits.size)
                .put("valueCents", hits.sumOf { (it.opt("dollarsCents") as? Number)?.toLong() ?: 0L })
        }
        val pipelineRows = pipeline.filter { it.optInt("count", 0) > 0 }
        val openDeals = objsOf(asOf, "deals")
            .filter { it.optString("status") != LrwDeals.STATUS_PAID && it.optString("status") != LrwDeals.STATUS_LOST }
            .map { d ->
                val cents = d.optLong("priceCents", 0L).coerceAtLeast(0L)
                JSONObject().put("id", clean(d.optString("id"), 80)).put("name", clean(d.optString("lead"), 140))
                    .put("sold", clean(d.optString("sold"), 100)).put("status", d.optString("status"))
                    .put("statusLabel", LrwDeals.statusLabel(d.optString("status"))).put("valueCents", cents).put("value", LrwWeekly.money(cents))
            }
            .sortedWith(compareBy<JSONObject> { it.optString("name").lowercase(Locale.US) }.thenBy { it.optString("id") })
        val unpaid = LrwDeals.unpaidList(asOf, endMs).map { d ->
            val cents = d.optLong("priceCents", 0L).coerceAtLeast(0L)
            val since = LrwDeals.unpaidSince(d)
            val ageDays = (endMs - since).coerceAtLeast(0L) / DAY_MS
            JSONObject().put("name", clean(d.optString("lead"), 140)).put("amountCents", cents).put("amount", LrwWeekly.money(cents))
                .put("ageDays", ageDays).put("detail", "${LrwWeekly.money(cents)} · ${LrwDeals.unpaidAgeLine(d, endMs)}")
        }
        return JSONObject()
            .put("pipeline", arrObjs(pipeline)).put("pipelineRows", arrObjs(pipelineRows)).put("pipelineEmptyLine", NO_PIPELINE)
            .put("openDeals", arrObjs(openDeals)).put("openDealsEmptyLine", NO_OPEN_DEALS)
            .put("unpaidInvoices", arrObjs(unpaid)).put("unpaidEmptyLine", NO_UNPAID)
    }

    fun copyLines(r: JSONObject): List<String> {
        val lines = mutableListOf<String>()
        val month = r.optJSONObject("month") ?: JSONObject()
        lines.add("Local Reach Workshop client report")
        lines.add("${r.optString("clientLabel")} · ${month.optString("label")}")
        lines.add(r.optJSONObject("cover")?.optString("sentence").orEmpty())
        lines.add("")
        lines.add("The month at a glance")
        lines.add("Money")
        val money = r.optJSONArray("money") ?: JSONArray()
        for (i in 0 until money.length()) {
            val c = money.optJSONObject(i) ?: continue
            val sub = c.optString("sub")
            lines.add("${c.optString("title")}: ${c.optString("value")}${if (sub.isNotBlank()) " — $sub" else ""}")
        }
        lines.add("Work")
        val work = r.optJSONArray("work") ?: JSONArray()
        for (i in 0 until work.length()) {
            val c = work.optJSONObject(i) ?: continue
            lines.add("${c.optString("title")}: ${c.optString("value")} (${c.optString("change")} from last month)")
        }
        lines.add("")
        lines.add("What we did for you")
        val did = r.optJSONArray("did") ?: JSONArray()
        if (did.length() == 0) lines.add(NOTHING_DID)
        else for (i in 0 until did.length()) lines.add("- ${did.optString(i)}")
        lines.add("")
        lines.add("Results")
        val results = r.optJSONArray("results") ?: JSONArray()
        for (i in 0 until results.length()) {
            val x = results.optJSONObject(i) ?: continue
            lines.add("- ${x.optString("title")}: ${x.optString("sentence")}")
        }
        lines.add("")
        lines.add("Where the month ended")
        val ending = r.optJSONObject("ending") ?: JSONObject()
        lines.add("Pipeline at month end")
        val pipeline = ending.optJSONArray("pipelineRows") ?: JSONArray()
        if (pipeline.length() == 0) lines.add(NO_PIPELINE)
        else for (i in 0 until pipeline.length()) {
            val p = pipeline.optJSONObject(i) ?: continue
            val n = p.optInt("count", 0)
            lines.add("- ${p.optString("label")}: $n ${plural(n, "lead", "leads")} · ${LrwWeekly.money(p.optLong("valueCents", 0L))}")
        }
        lines.add("Open deals")
        val open = ending.optJSONArray("openDeals") ?: JSONArray()
        if (open.length() == 0) lines.add(NO_OPEN_DEALS)
        else for (i in 0 until open.length()) {
            val d = open.optJSONObject(i) ?: continue
            lines.add("- ${d.optString("name")}: ${d.optString("value")} · ${d.optString("statusLabel")}")
        }
        lines.add("Unpaid invoices")
        val unpaid = ending.optJSONArray("unpaidInvoices") ?: JSONArray()
        if (unpaid.length() == 0) lines.add(NO_UNPAID)
        else for (i in 0 until unpaid.length()) {
            val u = unpaid.optJSONObject(i) ?: continue
            lines.add("- ${u.optString("name")}: ${u.optString("detail")}")
        }
        val notDone = r.optJSONArray("notDone") ?: JSONArray()
        if (notDone.length() > 0) {
            lines.add("")
            lines.add("What we did not get to")
            for (i in 0 until notDone.length()) {
                val n = notDone.optJSONObject(i) ?: continue
                lines.add("- ${n.optString("name")}: ${n.optString("detail")}")
            }
        }
        lines.add("")
        lines.add("Month by month")
        val strip = r.optJSONArray("strip") ?: JSONArray()
        for (i in 0 until strip.length()) {
            val row = strip.optJSONObject(i) ?: continue
            val leads = row.optInt("leads", 0); val replies = row.optInt("replies", 0); val deals = row.optInt("dealsClosed", 0)
            lines.add("${row.optString("label")}: $leads ${plural(leads, "lead", "leads")}, $replies ${plural(replies, "reply", "replies")}, $deals ${plural(deals, "deal closed", "deals closed")}, ${LrwWeekly.money(row.optLong("invoicedCents", 0L))} invoiced, ${LrwWeekly.money(row.optLong("paidCents", 0L))} paid")
        }
        lines.add("")
        lines.add(r.optString("footer"))
        return lines
    }

    private fun mdCell(v: String?): String = clean(v, 300).replace("|", "\\|")

    fun markdown(r: JSONObject): String {
        val lines = mutableListOf<String>()
        val month = r.optJSONObject("month") ?: JSONObject()
        lines.add("# Local Reach Workshop client report — ${mdCell(r.optString("clientLabel"))}")
        lines.add("")
        lines.add("**${mdCell(r.optString("clientLabel"))} · ${mdCell(month.optString("label"))}**")
        lines.add("")
        lines.add(r.optJSONObject("cover")?.optString("sentence").orEmpty())
        lines.add("")
        lines.add("## The month at a glance"); lines.add(""); lines.add("### Money"); lines.add("")
        val money = r.optJSONArray("money") ?: JSONArray()
        for (i in 0 until money.length()) {
            val c = money.optJSONObject(i) ?: continue
            val sub = c.optString("sub")
            lines.add("- **${mdCell(c.optString("title"))}:** ${c.optString("value")}${if (sub.isNotBlank()) " — ${mdCell(sub)}" else ""}")
        }
        lines.add(""); lines.add("### Work"); lines.add("")
        val work = r.optJSONArray("work") ?: JSONArray()
        for (i in 0 until work.length()) {
            val c = work.optJSONObject(i) ?: continue
            lines.add("- **${mdCell(c.optString("title"))}:** ${c.optString("value")} (${c.optString("change")} from last month)")
        }
        lines.add(""); lines.add("## What we did for you"); lines.add("")
        val did = r.optJSONArray("did") ?: JSONArray()
        if (did.length() == 0) lines.add(NOTHING_DID)
        else for (i in 0 until did.length()) lines.add("- ${did.optString(i)}")
        lines.add(""); lines.add("## Results"); lines.add("")
        val results = r.optJSONArray("results") ?: JSONArray()
        for (i in 0 until results.length()) {
            val x = results.optJSONObject(i) ?: continue
            lines.add("- **${mdCell(x.optString("title"))}:** ${x.optString("sentence")}")
        }
        lines.add(""); lines.add("## Where the month ended"); lines.add(""); lines.add("### Pipeline at month end"); lines.add("")
        val ending = r.optJSONObject("ending") ?: JSONObject()
        val pipeline = ending.optJSONArray("pipelineRows") ?: JSONArray()
        if (pipeline.length() == 0) lines.add(NO_PIPELINE)
        else for (i in 0 until pipeline.length()) {
            val p = pipeline.optJSONObject(i) ?: continue
            val n = p.optInt("count", 0)
            lines.add("- **${mdCell(p.optString("label"))}:** $n ${plural(n, "lead", "leads")} · ${LrwWeekly.money(p.optLong("valueCents", 0L))}")
        }
        lines.add(""); lines.add("### Open deals"); lines.add("")
        val open = ending.optJSONArray("openDeals") ?: JSONArray()
        if (open.length() == 0) lines.add(NO_OPEN_DEALS)
        else for (i in 0 until open.length()) {
            val d = open.optJSONObject(i) ?: continue
            lines.add("- **${mdCell(d.optString("name"))}:** ${d.optString("value")} · ${mdCell(d.optString("statusLabel"))}")
        }
        lines.add(""); lines.add("### Unpaid invoices"); lines.add("")
        val unpaid = ending.optJSONArray("unpaidInvoices") ?: JSONArray()
        if (unpaid.length() == 0) lines.add(NO_UNPAID)
        else for (i in 0 until unpaid.length()) {
            val u = unpaid.optJSONObject(i) ?: continue
            lines.add("- **${mdCell(u.optString("name"))}:** ${mdCell(u.optString("detail"))}")
        }
        val notDone = r.optJSONArray("notDone") ?: JSONArray()
        if (notDone.length() > 0) {
            lines.add(""); lines.add("## What we did not get to"); lines.add("")
            for (i in 0 until notDone.length()) {
                val n = notDone.optJSONObject(i) ?: continue
                lines.add("- **${mdCell(n.optString("name"))}:** ${mdCell(n.optString("detail"))}")
            }
        }
        lines.add(""); lines.add("## Month by month"); lines.add("")
        lines.add("| Month | Leads | Replies | Deals closed | Invoiced | Paid |")
        lines.add("| --- | --- | --- | --- | --- | --- |")
        val strip = r.optJSONArray("strip") ?: JSONArray()
        for (i in 0 until strip.length()) {
            val row = strip.optJSONObject(i) ?: continue
            lines.add("| ${mdCell(row.optString("label"))} | ${row.optInt("leads", 0)} | ${row.optInt("replies", 0)} | ${row.optInt("dealsClosed", 0)} | ${LrwWeekly.money(row.optLong("invoicedCents", 0L))} | ${LrwWeekly.money(row.optLong("paidCents", 0L))} |")
        }
        lines.add(""); lines.add(r.optString("footer")); lines.add("")
        return lines.joinToString("\n")
    }

    /** Builds one monthly client report for a real client and a local calendar month. */
    fun report(rawWorkspace: JSONObject, now: Long = System.currentTimeMillis(), offsetMonths: Int = 0, clientRaw: String = ""): JSONObject {
        val w = LrwRules.parse(rawWorkspace.toString(), now)
        LrwDeals.ensureDeals(w)
        val start = LrwWeekly.monthStartForOffset(now, offsetMonths)
        val end = LrwWeekly.addMonthsLocal(start, 1)
        val endMs = end - 1
        val allClients = clientNames(w)
        val wanted = clean(clientRaw, 140)
        val matched = if (wanted.isNotEmpty()) allClients.firstOrNull { it.equals(wanted, ignoreCase = true) } else null
        val client = if (wanted.isNotEmpty()) (matched ?: wanted) else (allClients.firstOrNull() ?: "")
        val clientLabel = client.ifBlank { "No client" }
        val hasClientRows = client.isNotEmpty() && allClients.any { it.equals(client, ignoreCase = true) }
        val scope = scopedWorkspace(w, client)
        val allEvents = eventsOf(scope)
        val events = allEvents.filter { it.optLong("at", 0L) >= start && it.optLong("at", 0L) < end }
        val prevStart = LrwWeekly.addMonthsLocal(start, -1)
        val prevEvents = allEvents.filter { it.optLong("at", 0L) >= prevStart && it.optLong("at", 0L) < start }
        val cur = LrwWeekly.totals(scope, events)
        val prev = LrwWeekly.totals(scope, prevEvents)
        val asOf = asOfEnd(scope, end)
        val unpaidRows = LrwDeals.unpaidList(asOf, endMs)
        val unpaidCents = unpaidRows.sumOf { it.optLong("priceCents", 0L).coerceAtLeast(0L) }
        val money = LrwWeekly.moneyRows(cur, unpaidCents, unpaidRows.size, "month")
        val work = LrwWeekly.workRows(cur, prev).map { JSONObject(it.toString()).put("changeFrom", "last month") }
        val rates = LrwWeekly.rateRows(cur)
        val results = resultRows(cur, rates)
        val empty = !cur.hasActivity
        val cal = Calendar.getInstance().apply { timeInMillis = start }
        val monthName = LrwWeekly.FULL_MONTHS[cal.get(Calendar.MONTH)].lowercase(Locale.US)
        val coverSentence = if (empty) NO_ACTIVITY else
            "in $monthName you got ${cur.leadsFound} ${plural(cur.leadsFound, "new lead", "new leads")}, ${cur.replies} ${plural(cur.replies, "reply", "replies")} and ${cur.dealsClosed} ${plural(cur.dealsClosed, "closed deal", "closed deals")} for ${LrwWeekly.money(cur.paidCents)} paid."
        val ending = endingFor(asOf, endMs)
        val allNeeds = LrwWeekly.needsWork(asOf, endMs)
        val notDone = mutableListOf<JSONObject>()
        for (i in 0 until allNeeds.length()) {
            val n = allNeeds.optJSONObject(i) ?: continue
            if (n.optString("kind") == "followup" || n.optString("kind") == "draft") notDone.add(n)
        }
        val strip = monthStrip(scope, start)
        val did = didLines(events)
        val missing = missingFor(cur, rates, events, scope)
        val footerComplete = missing.isEmpty()
        val monthText = LrwWeekly.monthLabel(start)
        val footer = if (footerComplete) "Everything above comes from our own workspace records for $monthText. No numbers are estimated."
        else "Figures missing from this report: " + missing.joinToString("; ") { "${it.optString("label")} (${it.optString("reason")})" } + "."
        val label = if (empty) NO_ACTIVITY else ""
        val key = LrwWeekly.monthKey(start)
        val cover = JSONObject().put("client", clientLabel).put("month", monthText).put("sentence", coverSentence)
        val result = JSONObject()
            .put("generatedAt", now)
            .put("offsetMonths", offsetMonths)
            .put("isCurrentMonth", offsetMonths == 0)
            .put("client", client)
            .put("clientLabel", clientLabel)
            .put("hasClientRows", hasClientRows)
            .put("clients", arrStrings(allClients))
            .put("month", JSONObject().put("start", start).put("end", end).put("offsetMonths", offsetMonths)
                .put("isCurrentMonth", offsetMonths == 0).put("key", key).put("label", monthText).put("shortLabel", LrwWeekly.monthShortLabel(start)))
            .put("cover", cover)
            .put("coverLine", "$clientLabel · $monthText — $coverSentence")
            .put("empty", empty)
            .put("emptyLine", label)
            .put("totals", totalsJson(cur))
            .put("previousTotals", totalsJson(prev))
            .put("money", arrObjs(money))
            .put("work", arrObjs(work))
            .put("rates", arrObjs(rates))
            .put("did", arrStrings(did))
            .put("didEmptyLine", if (did.isEmpty()) NOTHING_DID else "")
            .put("results", arrObjs(results))
            .put("ending", ending)
            .put("notDone", arrObjs(notDone))
            .put("showNotDone", notDone.isNotEmpty())
            .put("strip", arrObjs(strip))
            .put("missing", arrObjs(missing))
            .put("footerComplete", footerComplete)
            .put("footer", footer)
            .put("fileName", reportFileName(clientLabel, key))
        result.put("copyText", copyLines(result).joinToString("\n"))
        result.put("markdown", markdown(result))
        return result
    }

    private fun totalsJson(t: LrwWeekly.Totals): JSONObject = JSONObject()
        .put("hasActivity", t.hasActivity).put("eventCount", t.eventCount)
        .put("leadsFound", t.leadsFound).put("sent", t.sent).put("replies", t.replies)
        .put("interestedReplies", t.interestedReplies).put("callsVisits", t.callsVisits)
        .put("dealsClosed", t.dealsClosed).put("dealsValueCents", t.dealsValueCents)
        .put("invoicesSent", t.invoicesSent).put("paymentsReceived", t.paymentsReceived)
        .put("invoicedCents", t.invoicedCents).put("paidCents", t.paidCents)

    fun localTime(a: JSONArray?): Long {
        if (a == null) return 0L
        val cal = Calendar.getInstance()
        cal.set(a.optInt(0, 1970), a.optInt(1, 0), a.optInt(2, 1), a.optInt(3, 0), a.optInt(4, 0), a.optInt(5, 0))
        cal.set(Calendar.MILLISECOND, a.optInt(6, 0))
        return cal.timeInMillis
    }
}
