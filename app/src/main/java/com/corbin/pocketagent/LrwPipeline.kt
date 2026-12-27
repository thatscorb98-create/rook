package com.corbin.pocketagent

import org.json.JSONArray
import org.json.JSONObject
import java.util.Locale

data class LrwStageResult(
    val ok: Boolean,
    val error: String = "",
    val stage: JSONObject? = null,
    val message: String = ""
)

data class LrwLogResult(
    val ok: Boolean,
    val error: String = "",
    val event: JSONObject? = null,
    val duplicate: Boolean = false,
    val message: String = ""
)

/**
 * Piece 53: lead pipeline board rules shared with the desktop.
 * Same stages, filters, next steps and words as lrw-pipeline.js.
 */
object LrwPipeline {
    data class Def(val key: String, val label: String)
    data class ActionDef(val key: String, val label: String, val kind: String)

    val STAGES = listOf(
        Def("found", "Found"),
        Def("demo_built", "Demo built"),
        Def("outreach_sent", "Outreach sent"),
        Def("replied", "Replied"),
        Def("call_booked", "Call booked"),
        Def("visit_booked", "Visit booked"),
        Def("deal_won", "Deal won"),
        Def("paid", "Paid"),
        Def("lost", "Lost"),
        Def("cold", "Cold")
    )
    val FILTERS = listOf(
        Def("all", "All"),
        Def("due_now", "Due now"),
        Def("needs_demo", "Needs a demo"),
        Def("waiting_on_reply", "Waiting on reply"),
        Def("unpaid", "Unpaid"),
        Def("lost", "Lost")
    )
    val ACTIONS = listOf(
        ActionDef("call", "Log call", "call_made"),
        ActionDef("visit", "Log visit", "visit_made"),
        ActionDef("reply", "Log reply", "reply_received"),
        ActionDef("meeting", "Log meeting", "meeting_booked"),
        ActionDef("deal_won", "Log deal won", "deal_won"),
        ActionDef("deal_lost", "Log deal lost", "deal_lost")
    )
    private val EVENT_LABELS = mapOf(
        "lead_found" to "Lead found", "site_checked" to "Site checked", "demo_built" to "Demo built",
        "demo_sent" to "Demo sent", "draft_written" to "Draft written", "message_sent" to "Message sent",
        "email_sent" to "Email sent", "reply_received" to "Reply received", "follow_up_sent" to "Follow-up sent",
        "follow_up_scheduled" to "Follow-up scheduled", "follow_up_stopped" to "Follow-up stopped",
        "call_made" to "Call made", "visit_made" to "Visit made", "meeting_booked" to "Meeting booked",
        "deal_won" to "Deal won", "deal_lost" to "Deal lost", "invoice_sent" to "Invoice sent",
        "invoice_paid" to "Invoice paid", "run_ok" to "Run finished", "run_failed" to "Run failed"
    )
    private val CONTACT_KINDS = listOf("email_sent", "message_sent", "follow_up_sent", "call_made", "visit_made", "meeting_booked", "reply_received")

    private fun clean(v: String?, max: Int = 300): String = (v ?: "").replace(Regex("\\s+"), " ").trim().take(max)

    fun stageLabel(key: String?): String = STAGES.firstOrNull { it.key == (key ?: "").lowercase(Locale.US) }?.label ?: "Found"

    fun normalizeStage(v: String?): String {
        val s = clean(v, 60).lowercase(Locale.US).replace(Regex("[\\s-]+"), "_")
        return if (STAGES.any { it.key == s }) s else ""
    }

    /** Paid is never set by hand. It comes only from real Stripe data. */
    fun isValidOverride(v: String?): String {
        val s = normalizeStage(v)
        return if (s.isNotEmpty() && s != "paid") s else ""
    }

    fun eventLabel(kind: String?): String {
        val k = kind ?: ""
        return EVENT_LABELS[k] ?: clean(k, 60).ifBlank { "Event" }
    }

    fun filtersJson(): JSONArray {
        val out = JSONArray()
        for (f in FILTERS) out.put(JSONObject().put("key", f.key).put("label", f.label))
        return out
    }

    fun actionsJson(): JSONArray {
        val out = JSONArray()
        for (a in ACTIONS) out.put(JSONObject().put("key", a.key).put("label", a.label).put("kind", a.kind))
        return out
    }

    fun leadEvents(ws: JSONObject, lead: JSONObject): List<JSONObject> {
        val name = clean(lead.optString("name"), 160).lowercase(Locale.US)
        val out = ArrayList<JSONObject>()
        if (name.isEmpty()) return out
        val events = ws.optJSONArray("events") ?: return out
        for (i in 0 until events.length()) {
            val e = events.optJSONObject(i) ?: continue
            if (clean(e.optString("name"), 160).lowercase(Locale.US) == name) out.add(e)
        }
        return out
    }

    private fun hasKind(evs: List<JSONObject>, kind: String): Boolean = evs.any { it.optString("kind") == kind }

    fun latestEvent(ws: JSONObject, lead: JSONObject, evs: List<JSONObject>? = null): JSONObject {
        val list = evs ?: leadEvents(ws, lead)
        var best: JSONObject? = null
        for (e in list) {
            if (best == null || e.optLong("at", 0L) >= best.optLong("at", 0L)) best = e
        }
        if (best != null) {
            val kind = best.optString("kind")
            return JSONObject().put("kind", kind).put("label", eventLabel(kind)).put("at", best.optLong("at", 0L))
        }
        val found = lead.optLong("foundAt", 0L)
        if (found > 0L) return JSONObject().put("kind", "lead_found").put("label", "Lead found").put("at", found)
        return JSONObject().put("kind", "").put("label", "No events yet").put("at", 0L)
    }

    private fun lastContactAt(ws: JSONObject, lead: JSONObject, evs: List<JSONObject>): Long {
        var last = 0L
        for (e in evs) if (e.optString("kind") in CONTACT_KINDS) last = maxOf(last, e.optLong("at", 0L))
        last = maxOf(last, lead.optLong("lastSendAt", 0L), lead.optLong("lastReplyAt", 0L))
        if (last <= 0L) last = maxOf(lead.optLong("foundAt", 0L), 0L)
        return last
    }

    fun hasDemo(ws: JSONObject, lead: JSONObject): Boolean {
        val name = clean(lead.optString("name"), 140).lowercase(Locale.US)
        if (name.isEmpty()) return false
        val demos = ws.optJSONArray("demos") ?: return false
        for (i in 0 until demos.length()) {
            val d = demos.optJSONObject(i) ?: continue
            if (clean(d.optString("lead"), 140).lowercase(Locale.US) == name) return true
        }
        return false
    }

    fun dealForLead(ws: JSONObject, lead: JSONObject): JSONObject? {
        val name = clean(lead.optString("name"), 140).lowercase(Locale.US)
        if (name.isEmpty()) return null
        val code = LrwDeals.leadKey(lead)
        val deals = ws.optJSONArray("deals") ?: return null
        for (i in 0 until deals.length()) {
            val d = deals.optJSONObject(i) ?: continue
            if (clean(d.optString("lead"), 140).lowercase(Locale.US) == name || clean(d.optString("leadId"), 80) == code) return d
        }
        return null
    }

    fun autoStageKey(ws: JSONObject, lead: JSONObject, deal: JSONObject?, evs: List<JSONObject>): String {
        val paid = (deal != null && (deal.optString("status") == LrwDeals.STATUS_PAID || deal.optString("invoiceStatus") == LrwDeals.INVOICE_PAID || deal.optLong("paidAt", 0L) > 0L)) || hasKind(evs, "invoice_paid")
        if (paid) return "paid"
        val won = (deal != null && deal.optString("status") != LrwDeals.STATUS_LOST && (deal.optString("status") == LrwDeals.STATUS_WON || deal.optString("status") == LrwDeals.STATUS_INVOICE_SENT)) || hasKind(evs, "deal_won")
        if (won) return "deal_won"
        val lost = (deal != null && deal.optString("status") == LrwDeals.STATUS_LOST) || hasKind(evs, "deal_lost")
        if (lost) return "lost"
        if (hasKind(evs, "visit_made")) return "visit_booked"
        if (hasKind(evs, "call_made") || hasKind(evs, "meeting_booked")) return "call_booked"
        if (hasKind(evs, "reply_received")) return "replied"
        val replied = LrwOutreach.normalizeSorter(if (deal != null) deal.optString("sorter") else lead.optString("sorter"))
        val stoppedCold = lead.optString("followUpState") == LrwOutreach.STATE_STOPPED && lead.optString("followUpStopReason") == "two follow-ups sent"
        if (stoppedCold && replied.isBlank()) return "cold"
        if (hasKind(evs, "email_sent") || hasKind(evs, "message_sent") || hasKind(evs, "follow_up_sent") || lead.optLong("lastSendAt", 0L) > 0L) return "outreach_sent"
        if (hasKind(evs, "demo_built") || hasDemo(ws, lead)) return "demo_built"
        return "found"
    }

    fun stageInfo(ws: JSONObject, lead: JSONObject, deal: JSONObject?, evs: List<JSONObject>): JSONObject {
        val auto = autoStageKey(ws, lead, deal, evs)
        val hand = isValidOverride(lead.optString("stageOverride"))
        val useHand = hand.isNotEmpty()
        val key = if (useHand) hand else auto
        val label = stageLabel(key)
        return JSONObject()
            .put("key", key)
            .put("label", label)
            .put("auto", auto)
            .put("isOverride", useHand)
            .put("line", label + if (useHand) " · set by you" else "")
    }

    private fun eventAt(evs: List<JSONObject>, kinds: List<String>): Long {
        var at = 0L
        for (e in evs) if (e.optString("kind") in kinds) at = maxOf(at, e.optLong("at", 0L))
        return at
    }

    private fun step(kind: String, label: String, at: Long, dueNow: Boolean, target: String): JSONObject =
        JSONObject().put("kind", kind).put("label", label).put("at", at.coerceAtLeast(0L)).put("dueNow", dueNow).put("target", target)

    fun nextStep(ws: JSONObject, lead: JSONObject, deal: JSONObject?, evs: List<JSONObject>, stage: JSONObject, now: Long): JSONObject {
        val key = stage.optString("key")
        if (key == "lost" || key == "cold") return step("none", "No next step", 0L, false, "")
        if (key == "paid") return step("none", "Nothing due", 0L, false, "")
        if (key == "deal_won") {
            if (deal != null) {
                if (deal.optString("invoiceStatus") == LrwDeals.INVOICE_UNPAID && deal.optString("paymentLinkId").isNotBlank()) return step("chase_invoice", "Chase unpaid invoice", 0L, true, "unpaid")
                if (deal.optString("invoiceStatus") == LrwDeals.INVOICE_EXPIRED) return step("fix_link", "Fix expired payment link", 0L, true, "deal")
                if (deal.optString("paymentLink").isBlank() && deal.optString("status") != LrwDeals.STATUS_LOST) return step("send_link", "Create payment link", 0L, true, "deal")
                return step("chase_invoice", "Chase unpaid invoice", 0L, true, "unpaid")
            }
            return step("send_link", "Create payment link", 0L, true, "deal")
        }
        if (key == "call_booked") {
            val at = if (lead.optLong("callAt", 0L) > 0L) lead.optLong("callAt", 0L) else (eventAt(evs, listOf("call_made", "meeting_booked")).takeIf { it > 0L } ?: lead.optLong("stageOverrideAt", 0L))
            return step("call", "Call booked", at, if (at > 0L) at <= now else true, "lead")
        }
        if (key == "visit_booked") {
            val at = if (lead.optLong("visitAt", 0L) > 0L) lead.optLong("visitAt", 0L) else (eventAt(evs, listOf("visit_made")).takeIf { it > 0L } ?: lead.optLong("stageOverrideAt", 0L))
            return step("visit", "Visit booked", at, if (at > 0L) at <= now else true, "lead")
        }
        if (key == "replied") {
            val latestReply = evs.lastOrNull { it.optString("kind") == "reply_received" }
            val sorter = LrwOutreach.normalizeSorter(lead.optString("sorter").ifBlank { latestReply?.optString("sorter") ?: "" })
            if (sorter == "interested") return step("book_call", "Book a call", 0L, true, "lead")
            return step("follow_up_reply", "Follow up on reply", 0L, true, "lead")
        }
        if (key == "outreach_sent") {
            val at = lead.optLong("nextFollowUpAt", 0L)
            if (at > 0L) return step("follow_up", "Send follow-up", at, at <= now, "lead")
            return step("follow_up", "Send follow-up", 0L, true, "lead")
        }
        if (key == "demo_built") {
            if (hasDemo(ws, lead)) return step("send_demo", "Send the demo", 0L, true, "demo")
            return step("build_demo", "Build a demo", 0L, true, "lead")
        }
        if (!hasDemo(ws, lead)) return step("build_demo", "Build a demo", 0L, true, "lead")
        val sent = hasKind(evs, "email_sent") || hasKind(evs, "message_sent") || hasKind(evs, "follow_up_sent") || lead.optLong("lastSendAt", 0L) > 0L
        if (!sent) return step("send_demo", "Send the demo", 0L, true, "demo")
        val at = lead.optLong("nextFollowUpAt", 0L)
        if (at > 0L) return step("follow_up", "Send follow-up", at, at <= now, "lead")
        return step("follow_up", "Send follow-up", 0L, true, "lead")
    }

    fun rowFor(ws: JSONObject, lead: JSONObject, now: Long): JSONObject {
        val evs = leadEvents(ws, lead)
        val deal = dealForLead(ws, lead)
        val stage = stageInfo(ws, lead, deal, evs)
        val ns = nextStep(ws, lead, deal, evs, stage, now)
        val last = latestEvent(ws, lead, evs)
        val stageKey = stage.optString("key")
        val nsKind = ns.optString("kind")
        val unpaid = deal != null && deal.optString("status") != LrwDeals.STATUS_PAID && deal.optString("status") != LrwDeals.STATUS_LOST && deal.optString("invoiceStatus") == LrwDeals.INVOICE_UNPAID && deal.optString("paymentLinkId").isNotBlank()
        val flags = JSONObject()
            .put("due_now", ns.optBoolean("dueNow", false))
            .put("needs_demo", nsKind == "build_demo")
            .put("waiting_on_reply", stageKey == "outreach_sent")
            .put("unpaid", unpaid)
            .put("lost", stageKey == "lost")
        return JSONObject()
            .put("leadId", LrwDeals.leadKey(lead))
            .put("name", clean(lead.optString("name"), 140))
            .put("phone", clean(lead.optString("phone"), 60))
            .put("address", clean(lead.optString("address"), 220))
            .put("stage", stage)
            .put("lastEvent", last)
            .put("nextStep", ns)
            .put("lastContactAt", lastContactAt(ws, lead, evs))
            .put("dealId", if (deal != null) clean(deal.optString("id"), 80) else "")
            .put("dollarsCents", if (deal != null) deal.optLong("priceCents", 0L).coerceAtLeast(0L) else JSONObject.NULL)
            .put("dueNow", ns.optBoolean("dueNow", false))
            .put("flags", flags)
    }

    fun filterKey(v: String?): String {
        val s = clean(v, 40).lowercase(Locale.US)
        return if (FILTERS.any { it.key == s }) s else "all"
    }

    fun board(ws: JSONObject, filter: String? = "all", now: Long = System.currentTimeMillis()): JSONObject {
        val f = filterKey(filter)
        val rows = ArrayList<JSONObject>()
        val leads = ws.optJSONArray("leads") ?: JSONArray()
        for (i in 0 until leads.length()) {
            val l = leads.optJSONObject(i) ?: continue
            if (clean(l.optString("name"), 140).isEmpty()) continue
            rows.add(rowFor(ws, l, now))
        }
        val counts = JSONObject()
        for (def in FILTERS) {
            val n = if (def.key == "all") rows.size else rows.count { it.optJSONObject("flags")?.optBoolean(def.key, false) == true }
            counts.put(def.key, n)
        }
        val sorted = rows.sortedWith(Comparator { a, b ->
            val na = a.optJSONObject("nextStep") ?: JSONObject()
            val nb = b.optJSONObject("nextStep") ?: JSONObject()
            val ra = if (na.optBoolean("dueNow", false)) 0 else if (na.optLong("at", 0L) > 0L) 1 else 2
            val rb = if (nb.optBoolean("dueNow", false)) 0 else if (nb.optLong("at", 0L) > 0L) 1 else 2
            if (ra != rb) return@Comparator ra - rb
            if (ra == 1) {
                val c = na.optLong("at", 0L).compareTo(nb.optLong("at", 0L))
                if (c != 0) return@Comparator c
            }
            val c = a.optLong("lastContactAt", 0L).compareTo(b.optLong("lastContactAt", 0L))
            if (c != 0) return@Comparator c
            clean(a.optString("name"), 140).lowercase(Locale.US).compareTo(clean(b.optString("name"), 140).lowercase(Locale.US))
        })
        val outRows = JSONArray()
        for (r in sorted) {
            val flags = r.optJSONObject("flags") ?: JSONObject()
            if (f == "all" || flags.optBoolean(f, false)) outRows.put(r)
        }
        val outFilters = JSONArray()
        for (def in FILTERS) outFilters.put(JSONObject().put("key", def.key).put("label", def.label).put("count", counts.optInt(def.key, 0)))
        return JSONObject()
            .put("filter", f)
            .put("total", rows.size)
            .put("counts", counts)
            .put("filters", outFilters)
            .put("rows", outRows)
    }

    fun setStageOverride(ws: JSONObject, leadRef: String?, stageRaw: String?, now: Long = System.currentTimeMillis()): LrwStageResult {
        val lead = LrwDeals.findLead(ws, leadRef) ?: return LrwStageResult(false, "That lead was not found.")
        val raw = clean(stageRaw, 60).lowercase(Locale.US)
        if (raw.isEmpty() || raw == "auto" || raw == "automatic") {
            lead.put("stageOverride", "")
            lead.put("stageOverrideAt", 0L)
            return LrwStageResult(true, stage = JSONObject().put("key", "").put("label", "Automatic").put("line", "Automatic"), message = "Stage for ${lead.optString("name")} follows real events again.")
        }
        val key = normalizeStage(raw)
        if (key.isEmpty()) return LrwStageResult(false, "That stage was not recognized.")
        if (key == "paid") return LrwStageResult(false, "Paid comes only from Stripe. Pick another stage.")
        lead.put("stageOverride", key)
        lead.put("stageOverrideAt", now.coerceAtLeast(1L))
        val label = stageLabel(key)
        return LrwStageResult(true, stage = JSONObject().put("key", key).put("label", label).put("line", label + " · set by you"), message = "Stage for ${lead.optString("name")} set to $label by you.")
    }

    fun logAction(ws: JSONObject, leadRef: String?, actionRaw: String?, noteRaw: String? = "", refRaw: String? = null, now: Long = System.currentTimeMillis()): LrwLogResult {
        val lead = LrwDeals.findLead(ws, leadRef) ?: return LrwLogResult(false, "That lead was not found.")
        val action = clean(actionRaw, 40).lowercase(Locale.US)
        val def = ACTIONS.firstOrNull { it.key == action } ?: return LrwLogResult(false, "That log action was not recognized.")
        val note = clean(noteRaw, 300)
        val requestRef = clean(refRaw, 180)
        val events = LrwEvents.normalize(ws.optJSONArray("events"))
        ws.put("events", events)
        if (requestRef.isNotEmpty()) {
            for (i in 0 until events.length()) {
                val e = events.optJSONObject(i) ?: continue
                if (e.optString("ref") == requestRef && e.optString("name").equals(lead.optString("name"), ignoreCase = true) && e.optString("kind") == def.kind) {
                    return LrwLogResult(true, event = e, duplicate = true, message = "Already logged: ${eventLabel(def.kind)} for ${lead.optString("name")}.")
                }
            }
        }
        val ref = requestRef.ifEmpty { "pipeline:${LrwDeals.leadKey(lead)}:${def.kind}:$now:${(Math.random() * 1000000).toInt()}" }
        val deal = dealForLead(ws, lead)

        if (action == "deal_won") {
            if (deal != null) {
                val old = findEvent(ws, "deal_won", lead.optString("name"))
                if (old != null) return LrwLogResult(true, event = old, duplicate = true, message = "${lead.optString("name")} is already a won deal.")
                val ev = LrwEvents.add(ws, lead.optString("name"), "deal_won", outcome = "ok", amountCents = deal.optLong("priceCents", 0L), bot = "Rook", ref = ref, now = now, note = note)
                return LrwLogResult(true, event = ev, duplicate = false, message = "Logged deal won for ${lead.optString("name")} (${LrwDeals.money(deal.optLong("priceCents", 0L))}).")
            }
            val made = LrwDeals.markWon(ws, lead.optString("name"), now) ?: return LrwLogResult(false, "Could not log that deal won.")
            val ev = findEvent(ws, "deal_won", lead.optString("name"))
            if (ev != null) {
                if (note.isNotEmpty()) ev.put("note", note)
                ev.put("ref", ref)
            }
            return LrwLogResult(true, event = ev, duplicate = false, message = "Logged deal won for ${lead.optString("name")} (${LrwDeals.money(made.optLong("priceCents", 0L))}).")
        }
        if (action == "deal_lost") {
            if (deal != null && deal.optString("status") == LrwDeals.STATUS_PAID) return LrwLogResult(false, "This deal is already paid, so it cannot be marked lost.")
            if (deal != null) {
                if (deal.optString("status") == LrwDeals.STATUS_LOST) {
                    val old = findEvent(ws, "deal_lost", lead.optString("name"))
                    return LrwLogResult(true, event = old, duplicate = true, message = "${lead.optString("name")} is already marked lost.")
                }
                val (_, err) = LrwDeals.markLost(ws, deal.optString("id"), now)
                if (err.isNotBlank()) return LrwLogResult(false, err)
                val ev = findEvent(ws, "deal_lost", lead.optString("name"))
                if (ev != null) {
                    if (note.isNotEmpty()) ev.put("note", note)
                    ev.put("ref", ref)
                }
                return LrwLogResult(true, event = ev, duplicate = false, message = "Logged deal lost for ${lead.optString("name")}.")
            }
            val old = findEvent(ws, "deal_lost", lead.optString("name"))
            if (old != null) return LrwLogResult(true, event = old, duplicate = true, message = "${lead.optString("name")} is already marked lost.")
            val ev = LrwEvents.add(ws, lead.optString("name"), "deal_lost", outcome = "logged", ref = ref, now = now, note = note)
            return if (ev == null) LrwLogResult(false, "Could not log that deal lost.") else LrwLogResult(true, event = ev, duplicate = false, message = "Logged deal lost for ${lead.optString("name")}.")
        }
        val ev = LrwEvents.add(ws, lead.optString("name"), def.kind, outcome = if (def.kind == "reply_received") "logged" else "ok", ref = ref, now = now, note = note)
            ?: return LrwLogResult(false, "Could not log that event.")
        if (action == "call" || action == "meeting") lead.put("callAt", now)
        if (action == "visit") lead.put("visitAt", now)
        return LrwLogResult(true, event = ev, duplicate = false, message = "Logged ${def.label.removePrefix("Log ")} for ${lead.optString("name")}.")
    }

    private fun findEvent(ws: JSONObject, kind: String, name: String): JSONObject? {
        val events = ws.optJSONArray("events") ?: return null
        for (i in 0 until events.length()) {
            val e = events.optJSONObject(i) ?: continue
            if (e.optString("kind") == kind && e.optString("name").equals(name, ignoreCase = true)) return e
        }
        return null
    }
}
