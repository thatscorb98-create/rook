package com.corbin.pocketagent

import org.json.JSONArray
import org.json.JSONObject
import java.util.Locale

data class LrwWordingResult(
    val ok: Boolean,
    val error: String = "",
    val message: String = "",
    val draft: JSONObject? = null
)

/**
 * Piece 54: follow-up and draft performance rules shared with the desktop.
 * Every number comes from workspace.events only. Same words as lrw-performance.js.
 */
object LrwPerformance {
    const val MIN_SENDS = 5
    const val BEST_REPLY_PCT = 20
    const val BEST_DPS_CENTS = 1000L
    const val WEAK_REPLY_BELOW_PCT = 10
    const val LABEL_BEST = "Best so far"
    const val LABEL_STEADY = "Steady"
    const val LABEL_WEAK = "Weak — replace it"
    const val LABEL_NOT_ENOUGH = "Not enough sends yet"
    val STEP_DEFS = listOf("first" to "First send", "step1" to "Step 1", "step2" to "Step 2")
    const val OTHER_KEY = "other"
    const val OTHER_LABEL = "Invoice reminder"
    const val THRESHOLD_LINE = "Labels: fewer than 5 sends is Not enough sends yet. Best so far = reply rate 20% or more and dollars per send \$10.00 or more. Weak — replace it = reply rate under 10% and no dollars paid. Everything else with enough sends is Steady."
    const val RATE_LINE = "Reply rate = replies ÷ sends. Close rate = deals won ÷ replies. Dollars per send = dollars paid ÷ sends."
    const val NOTE_LINE = "Numbers count every draft that uses the same wording."
    private val SEND_KINDS = listOf("email_sent", "message_sent", "follow_up_sent")
    private val SEND_REF = Regex("^draft:(.+):send$")

    private data class Stat(
        var sent: Int = 0,
        var replies: Int = 0,
        var interestedReplies: Int = 0,
        var dealsWon: Int = 0,
        var dollarsPaidCents: Long = 0L
    )

    private data class SendRow(
        val idx: Int,
        val at: Long,
        val name: String,
        val rootId: String,
        val stepKey: String
    )

    private fun clean(v: String?, max: Int = 300): String = (v ?: "").replace(Regex("\\s+"), " ").trim().take(max)
    private fun num(v: Long?): Long = (v ?: 0L).coerceAtLeast(0L)
    private fun round1(v: Double): Double = Math.round(v * 10.0) / 10.0
    fun money(cents: Long): String = LrwRules.dollars(cents)

    fun findDraft(ws: JSONObject, id: String?): JSONObject? {
        val key = id ?: ""
        if (key.isBlank()) return null
        val drafts = ws.optJSONArray("drafts") ?: return null
        for (i in 0 until drafts.length()) {
            val d = drafts.optJSONObject(i) ?: continue
            if (d.optString("id") == key) return d
        }
        return null
    }

    private fun sendDraftId(ref: String?): String {
        val m = SEND_REF.matchEntire(ref ?: "") ?: return ""
        return m.groupValues[1]
    }

    fun draftStepKey(draft: JSONObject?): String {
        if (draft == null) return "first"
        if (draft.optBoolean("invoiceFollowUp", false)) return OTHER_KEY
        if (draft.optBoolean("followUp", false)) return if (draft.optInt("followUpIndex", 0) >= 2) "step2" else "step1"
        return "first"
    }

    fun draftRootId(ws: JSONObject, draft: JSONObject?): String {
        if (draft == null) return ""
        if (draft.optBoolean("followUp", false) || draft.optBoolean("invoiceFollowUp", false)) return clean(draft.optString("id"), 80)
        var cur: JSONObject = draft
        var curId = clean(draft.optString("id"), 80)
        for (i in 0 until 20) {
            val from = clean(cur.optString("fromWording"), 80)
            if (from.isEmpty() || from == curId) break
            val target = findDraft(ws, from) ?: break
            if (target.optBoolean("followUp", false) || target.optBoolean("invoiceFollowUp", false)) break
            cur = target
            curId = clean(target.optString("id"), 80)
        }
        return curId
    }

    private fun stepKeyForSend(ws: JSONObject, event: JSONObject): String {
        val id = sendDraftId(event.optString("ref"))
        val draft = if (id.isNotBlank()) findDraft(ws, id) else null
        if (draft != null) return draftStepKey(draft)
        if (id.startsWith("invoice-followup-")) return OTHER_KEY
        if (id.startsWith("followup-")) return if (id.endsWith("-2")) "step2" else "step1"
        return if (event.optString("kind") == "follow_up_sent") "step1" else "first"
    }

    fun labelFor(sent: Int, replies: Int, dollarsPaidCents: Long): String {
        val s = sent.coerceAtLeast(0)
        val r = replies.coerceAtLeast(0)
        val paid = dollarsPaidCents.coerceAtLeast(0L)
        if (s < MIN_SENDS) return LABEL_NOT_ENOUGH
        val replyOk = r * 100 >= s * BEST_REPLY_PCT
        val dpsOk = paid >= s.toLong() * BEST_DPS_CENTS
        if (replyOk && dpsOk) return LABEL_BEST
        val replyLow = r * 100 < s * WEAK_REPLY_BELOW_PCT
        if (replyLow && paid == 0L) return LABEL_WEAK
        return LABEL_STEADY
    }

    private fun finalize(sent: Int, replies: Int, interested: Int, deals: Int, paid: Long): JSONObject {
        val s = sent.coerceAtLeast(0)
        val r = replies.coerceAtLeast(0)
        val replyRate: Any = if (s > 0) round1((r * 100.0) / s) else JSONObject.NULL
        val closeRate: Any = if (r > 0) round1((deals * 100.0) / r) else JSONObject.NULL
        val dps: Any = if (s > 0) Math.round(paid.toDouble() / s) else JSONObject.NULL
        return JSONObject()
            .put("sent", s)
            .put("replies", r)
            .put("interestedReplies", interested.coerceAtLeast(0))
            .put("dealsWon", deals.coerceAtLeast(0))
            .put("dollarsPaidCents", paid.coerceAtLeast(0L))
            .put("replyRatePct", replyRate)
            .put("closeRatePct", closeRate)
            .put("dollarsPerSendCents", dps)
            .put("label", labelFor(s, r, paid))
    }

    private fun finalizeStat(st: Stat): JSONObject = finalize(st.sent, st.replies, st.interestedReplies, st.dealsWon, st.dollarsPaidCents)

    private fun topText(rows: List<JSONObject>, field: String, isMoney: Boolean): String {
        var max = 0L
        for (r in rows) max = maxOf(max, r.optLong(field, 0L))
        if (max <= 0L) return if (isMoney) "No dollars paid yet." else "No replies logged yet."
        val winners = rows.filter { it.optLong(field, 0L) == max }
        val valueText = if (isMoney) money(max) else "$max " + (if (max == 1L) "reply" else "replies")
        val labels = winners.map { it.optString("name") }
        if (labels.size == 1) return "${labels[0]} ($valueText)"
        return "Tie: ${labels.joinToString(" and ")} ($valueText each)"
    }

    /** Computes wording and step numbers from the real event log only. */
    fun performance(ws: JSONObject, now: Long = System.currentTimeMillis()): JSONObject {
        val draftsArr = ws.optJSONArray("drafts") ?: JSONArray()
        val drafts = ArrayList<JSONObject>()
        for (i in 0 until draftsArr.length()) draftsArr.optJSONObject(i)?.let { drafts.add(it) }
        val eventsArr = LrwEvents.normalize(ws.optJSONArray("events"))
        val events = ArrayList<JSONObject>()
        for (i in 0 until eventsArr.length()) eventsArr.optJSONObject(i)?.let { events.add(it) }

        val rootStats = LinkedHashMap<String, Stat>()
        val rootCounts = LinkedHashMap<String, Int>()
        val rootDraft = LinkedHashMap<String, JSONObject>()
        fun ensureRoot(id: String): Stat? {
            if (id.isEmpty()) return null
            return rootStats.getOrPut(id) { Stat() }
        }
        for (d in drafts) {
            val rootId = draftRootId(ws, d)
            if (rootId.isEmpty()) continue
            ensureRoot(rootId)
            rootCounts[rootId] = (rootCounts[rootId] ?: 0) + 1
            if (!rootDraft.containsKey(rootId)) rootDraft[rootId] = findDraft(ws, rootId) ?: d
        }
        val stepStats = LinkedHashMap<String, Stat>()
        for ((k, _) in STEP_DEFS) stepStats[k] = Stat()
        stepStats[OTHER_KEY] = Stat()
        val totals = Stat()
        val unlinked = Stat()

        val sends = ArrayList<SendRow>()
        for ((idx, e) in events.withIndex()) {
            if (e.optString("kind") !in SEND_KINDS) continue
            val draftId = sendDraftId(e.optString("ref"))
            val draft = if (draftId.isNotBlank()) findDraft(ws, draftId) else null
            val stepKey = stepKeyForSend(ws, e)
            val rootId = if (draft != null) draftRootId(ws, draft) else ""
            sends.add(SendRow(idx, e.optLong("at", 0L), clean(e.optString("name"), 160).lowercase(Locale.US), rootId, stepKey))
            totals.sent += 1
            stepStats[stepKey]?.let { it.sent += 1 }
            ensureRoot(rootId)?.let { it.sent += 1 }
        }
        fun latestSend(name: String, at: Long): SendRow? {
            var best: SendRow? = null
            for (s in sends) {
                if (s.name != name || s.at > at) continue
                if (best == null || s.at > best.at || (s.at == best.at && s.idx > best.idx)) best = s
            }
            return best
        }
        fun bump(send: SendRow?, field: String, amount: Long = 1L) {
            if (send == null) {
                when (field) {
                    "replies" -> unlinked.replies += amount.toInt()
                    "interestedReplies" -> unlinked.interestedReplies += amount.toInt()
                    "dealsWon" -> unlinked.dealsWon += amount.toInt()
                    "dollarsPaidCents" -> unlinked.dollarsPaidCents += amount
                }
                return
            }
            val st = stepStats[send.stepKey]
            if (st != null) when (field) {
                "replies" -> st.replies += amount.toInt()
                "interestedReplies" -> st.interestedReplies += amount.toInt()
                "dealsWon" -> st.dealsWon += amount.toInt()
                "dollarsPaidCents" -> st.dollarsPaidCents += amount
            }
            val rs = if (send.rootId.isNotEmpty()) rootStats[send.rootId] else null
            if (rs != null) when (field) {
                "replies" -> rs.replies += amount.toInt()
                "interestedReplies" -> rs.interestedReplies += amount.toInt()
                "dealsWon" -> rs.dealsWon += amount.toInt()
                "dollarsPaidCents" -> rs.dollarsPaidCents += amount
            }
        }
        for (e in events) {
            val name = clean(e.optString("name"), 160).lowercase(Locale.US)
            val at = e.optLong("at", 0L)
            when (e.optString("kind")) {
                "reply_received" -> {
                    totals.replies += 1
                    val interested = e.optString("sorter") == "interested"
                    if (interested) totals.interestedReplies += 1
                    val s = latestSend(name, at)
                    bump(s, "replies")
                    if (interested) bump(s, "interestedReplies")
                }
                "deal_won" -> {
                    totals.dealsWon += 1
                    bump(latestSend(name, at), "dealsWon")
                }
                "invoice_paid" -> {
                    val amount = e.optLong("amountCents", 0L).coerceAtLeast(0L)
                    totals.dollarsPaidCents += amount
                    bump(latestSend(name, at), "dollarsPaidCents", amount)
                }
            }
        }

        val draftRows = JSONArray()
        for (d in drafts) {
            val rootId = draftRootId(ws, d)
            val rs = rootStats[rootId] ?: Stat()
            val root = rootDraft[rootId] ?: d
            val id = clean(d.optString("id"), 80)
            val fin = finalizeStat(rs)
            fin.put("draftId", id)
            fin.put("rootId", rootId)
            fin.put("isCopy", rootId != id)
            fin.put("isFollowUp", d.optBoolean("followUp", false))
            fin.put("isInvoiceFollowUp", d.optBoolean("invoiceFollowUp", false))
            fin.put("stepKey", draftStepKey(d))
            fin.put("draftCount", rootCounts[rootId] ?: 1)
            val dropped = root.optBoolean("dropped", false)
            fin.put("kept", root.optBoolean("kept", false) && !dropped)
            fin.put("keptAt", root.optLong("keptAt", 0L).coerceAtLeast(0L))
            fin.put("dropped", dropped)
            fin.put("droppedAt", root.optLong("droppedAt", 0L).coerceAtLeast(0L))
            draftRows.put(fin)
        }
        val steps = JSONArray()
        val stepRows = ArrayList<JSONObject>()
        for ((key, label) in STEP_DEFS) {
            val st = stepStats[key] ?: Stat()
            val row = finalizeStat(st).put("key", key).put("name", label)
            steps.put(row)
            stepRows.add(row)
        }
        val otherStat = stepStats[OTHER_KEY] ?: Stat()
        val otherActive = otherStat.sent + otherStat.replies + otherStat.dealsWon + otherStat.dollarsPaidCents > 0L
        val other = finalizeStat(otherStat).put("key", OTHER_KEY).put("name", OTHER_LABEL).put("active", otherActive)
        val topRows = ArrayList<JSONObject>(stepRows)
        if (otherActive) topRows.add(other)
        val thresholds = JSONObject()
            .put("minSends", MIN_SENDS)
            .put("bestReplyPct", BEST_REPLY_PCT)
            .put("bestDollarsPerSendCents", BEST_DPS_CENTS)
            .put("weakReplyBelowPct", WEAK_REPLY_BELOW_PCT)
        val totalsObj = finalize(totals.sent, totals.replies, totals.interestedReplies, totals.dealsWon, totals.dollarsPaidCents)
            .put("unlinked", JSONObject()
                .put("replies", unlinked.replies)
                .put("interestedReplies", unlinked.interestedReplies)
                .put("dealsWon", unlinked.dealsWon)
                .put("dollarsPaidCents", unlinked.dollarsPaidCents))
        return JSONObject()
            .put("generatedAt", if (now > 0L) now else System.currentTimeMillis())
            .put("thresholds", thresholds)
            .put("thresholdLine", THRESHOLD_LINE)
            .put("rateLine", RATE_LINE)
            .put("noteLine", NOTE_LINE)
            .put("drafts", draftRows)
            .put("steps", steps)
            .put("other", other)
            .put("totals", totalsObj)
            .put("topReplies", topText(topRows, "replies", false))
            .put("topMoney", topText(topRows, "dollarsPaidCents", true))
    }

    fun keepWording(ws: JSONObject, draftId: String?, now: Long = System.currentTimeMillis()): LrwWordingResult {
        val draft = findDraft(ws, draftId) ?: return LrwWordingResult(false, "That draft was not found.")
        val root = findDraft(ws, draftRootId(ws, draft)) ?: draft
        root.put("kept", true)
        root.put("keptAt", if (now > 0L) now else System.currentTimeMillis())
        root.put("dropped", false)
        root.put("droppedAt", 0L)
        val title = clean(root.optString("subject"), 160).ifBlank { root.optString("id") }
        return LrwWordingResult(true, message = "Pinned \"$title\" so new leads use this wording first.", draft = root)
    }

    fun dropWording(ws: JSONObject, draftId: String?, now: Long = System.currentTimeMillis()): LrwWordingResult {
        val draft = findDraft(ws, draftId) ?: return LrwWordingResult(false, "That draft was not found.")
        val root = findDraft(ws, draftRootId(ws, draft)) ?: draft
        root.put("dropped", true)
        root.put("droppedAt", if (now > 0L) now else System.currentTimeMillis())
        root.put("kept", false)
        root.put("keptAt", 0L)
        val title = clean(root.optString("subject"), 160).ifBlank { root.optString("id") }
        return LrwWordingResult(true, message = "Dropped \"$title\". Nothing was deleted; its numbers stay.", draft = root)
    }

    /** Picks the newest kept wording that is not dropped. Null means use the new draft's own wording. */
    fun pickWording(ws: JSONObject): JSONObject? {
        val drafts = ws.optJSONArray("drafts") ?: return null
        val kept = ArrayList<JSONObject>()
        for (i in 0 until drafts.length()) {
            val d = drafts.optJSONObject(i) ?: continue
            if (d.optBoolean("followUp", false) || d.optBoolean("invoiceFollowUp", false)) continue
            if (draftRootId(ws, d) != clean(d.optString("id"), 80)) continue
            if (d.optBoolean("kept", false) && !d.optBoolean("dropped", false)) kept.add(d)
        }
        if (kept.isEmpty()) return null
        return kept.sortedWith(Comparator { a, b ->
            val c = b.optLong("keptAt", 0L).compareTo(a.optLong("keptAt", 0L))
            if (c != 0) c else b.optString("id").compareTo(a.optString("id"))
        }).first()
    }

    fun adaptLeadName(text: String?, oldLead: String?, newLead: String?): String {
        val oldName = clean(oldLead, 140)
        val newName = clean(newLead, 140)
        val src = text ?: ""
        if (oldName.isEmpty() || newName.isEmpty() || oldName.lowercase(Locale.US) == newName.lowercase(Locale.US)) return src
        return Regex(Regex.escape(oldName), RegexOption.IGNORE_CASE).replace(src) { newName }
    }

    /** Wording a brand new lead gets first. Null when no wording is kept. */
    fun wordingForLead(ws: JSONObject, leadName: String?): JSONObject? {
        val root = pickWording(ws) ?: return null
        val newLead = clean(leadName, 140)
        return JSONObject()
            .put("draftId", clean(root.optString("id"), 80))
            .put("lead", clean(root.optString("lead"), 140))
            .put("subject", adaptLeadName(root.optString("subject"), root.optString("lead"), newLead))
            .put("text", adaptLeadName(root.optString("text"), root.optString("lead"), newLead))
    }
}
