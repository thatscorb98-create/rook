package com.corbin.pocketagent

import org.json.JSONArray
import org.json.JSONObject

/** Result of reading real Stripe data for one deal. A failed read never changes paid state. */
data class LrwDealReadResult(
    val ok: Boolean,
    val error: String = "",
    val deal: JSONObject? = null,
    val changed: Boolean = false,
    val paid: Boolean = false,
    val alreadyPaid: Boolean = false,
    val invoiceStatus: String = "",
    val event: JSONObject? = null
)

/**
 * Piece 52: deal and Stripe invoice tracking rules shared with the desktop.
 * Paid state comes only from real Stripe Checkout Session data. Old workspaces keep working.
 */
object LrwDeals {
    const val DAY_MS = 24L * 60L * 60L * 1000L
    const val STATUS_WON = "won"
    const val STATUS_INVOICE_SENT = "invoice_sent"
    const val STATUS_PAID = "paid"
    const val STATUS_LOST = "lost"
    val STATUSES = listOf(STATUS_WON, STATUS_INVOICE_SENT, STATUS_PAID, STATUS_LOST)
    const val INVOICE_NONE = "none"
    const val INVOICE_UNPAID = "unpaid"
    const val INVOICE_PAID = "paid"
    const val INVOICE_EXPIRED = "expired"
    val INVOICE_STATES = listOf(INVOICE_NONE, INVOICE_UNPAID, INVOICE_PAID, INVOICE_EXPIRED)
    const val UNPAID_TITLE = "Unpaid invoices"
    const val DEALS_TITLE = "Deals and invoices"

    private fun clean(v: String?, max: Int = 400): String = (v ?: "").replace(Regex("\\s+"), " ").trim().take(max)

    fun money(cents: Long): String = LrwRules.dollars(cents)

    fun statusLabel(s: String?): String = when ((s ?: "").lowercase()) {
        STATUS_WON -> "Won"
        STATUS_INVOICE_SENT -> "Invoice sent"
        STATUS_PAID -> "Paid"
        STATUS_LOST -> "Lost"
        else -> "Won"
    }

    fun invoiceLabel(s: String?): String = when ((s ?: "").lowercase()) {
        INVOICE_UNPAID -> "Unpaid"
        INVOICE_PAID -> "Paid"
        INVOICE_EXPIRED -> "Expired"
        else -> "No payment link yet"
    }

    private fun normalizeStatus(v: String?): String {
        val s = (v ?: "").lowercase()
        return if (s in STATUSES) s else STATUS_WON
    }

    private fun normalizeInvoice(v: String?): String {
        val s = (v ?: "").lowercase()
        return if (s in INVOICE_STATES) s else INVOICE_NONE
    }

    fun findLead(ws: JSONObject, ref: String?): JSONObject? {
        val key = clean(ref, 160)
        if (key.isEmpty()) return null
        val leads = ws.optJSONArray("leads") ?: return null
        for (i in 0 until leads.length()) {
            val l = leads.optJSONObject(i) ?: continue
            if (l.optString("id").equals(key, ignoreCase = true) || l.optString("name").equals(key, ignoreCase = true)) return l
        }
        return null
    }

    fun leadKey(lead: JSONObject): String {
        val id = clean(lead.optString("id"), 80)
        return id.ifBlank { LrwRules.slug(lead.optString("name")) }
    }

    fun normalizeDeals(raw: JSONArray?): JSONArray {
        val out = JSONArray()
        if (raw == null) return out
        val seen = HashSet<String>()
        for (i in 0 until raw.length()) {
            val x = raw.optJSONObject(i) ?: continue
            val lead = clean(x.optString("lead"), 140)
            if (lead.isEmpty()) continue
            val id = clean(x.optString("id").ifBlank { "deal-" + LrwRules.slug(lead) }, 80)
            if (!seen.add(id)) continue
            var status = normalizeStatus(x.optString("status"))
            var invoiceStatus = normalizeInvoice(x.optString("invoiceStatus"))
            if (x.optLong("paidAt", 0L) > 0L && status != STATUS_PAID) status = STATUS_PAID
            if (status == STATUS_PAID) invoiceStatus = INVOICE_PAID
            out.put(JSONObject()
                .put("id", id)
                .put("leadId", clean(x.optString("leadId"), 80))
                .put("lead", lead)
                .put("sold", clean(x.optString("sold").ifBlank { "Website" }, 100).ifBlank { "Website" })
                .put("priceCents", x.optLong("priceCents", 0L).coerceAtLeast(0L))
                .put("wonAt", x.optLong("wonAt", 0L).coerceAtLeast(0L))
                .put("status", status)
                .put("invoiceStatus", invoiceStatus)
                .put("paymentLink", clean(x.optString("paymentLink"), 500))
                .put("paymentLinkId", clean(x.optString("paymentLinkId"), 120))
                .put("invoiceSentAt", x.optLong("invoiceSentAt", 0L).coerceAtLeast(0L))
                .put("paidAt", x.optLong("paidAt", 0L).coerceAtLeast(0L))
                .put("paidCents", if (x.has("paidCents") && !x.isNull("paidCents")) x.optLong("paidCents", 0L).coerceAtLeast(0L) else JSONObject.NULL)
                .put("lostAt", x.optLong("lostAt", 0L).coerceAtLeast(0L))
                .put("lastError", clean(x.optString("lastError"), 300))
                .put("lastCheckedAt", x.optLong("lastCheckedAt", 0L).coerceAtLeast(0L)))
        }
        return out
    }

    fun ensureDeals(ws: JSONObject): JSONArray {
        val list = normalizeDeals(ws.optJSONArray("deals"))
        ws.put("deals", list)
        return list
    }

    fun findDeal(ws: JSONObject, ref: String?): JSONObject? {
        val key = clean(ref, 160)
        if (key.isEmpty()) return null
        val deals = ws.optJSONArray("deals") ?: return null
        for (i in 0 until deals.length()) {
            val d = deals.optJSONObject(i) ?: continue
            if (d.optString("id").equals(key, ignoreCase = true) ||
                d.optString("lead").equals(key, ignoreCase = true) ||
                d.optString("paymentLinkId").equals(key, ignoreCase = true)) return d
        }
        return null
    }

    fun findDealForLead(ws: JSONObject, lead: JSONObject): JSONObject? {
        val key = leadKey(lead)
        val name = lead.optString("name")
        val deals = ws.optJSONArray("deals") ?: return null
        for (i in 0 until deals.length()) {
            val d = deals.optJSONObject(i) ?: continue
            if (d.optString("leadId") == key || d.optString("lead").equals(name, ignoreCase = true)) return d
        }
        return null
    }

    fun priceCentsForService(ws: JSONObject, service: String?): Long {
        val want = clean((service ?: "").ifBlank { "Website" }, 100).lowercase().ifBlank { "website" }
        val prices = ws.optJSONObject("brief")?.optJSONArray("prices") ?: JSONArray()
        var row: JSONObject? = null
        var fallback: JSONObject? = null
        for (i in 0 until prices.length()) {
            val p = prices.optJSONObject(i) ?: continue
            val svc = clean(p.optString("service"), 100).lowercase()
            if (svc == want) row = p
            if (svc == "website") fallback = p
        }
        val pick = row ?: fallback ?: return 34900L
        val m = Regex("(?:\\$|USD\\s*)([0-9][0-9,]*(?:\\.[0-9]+)?)", RegexOption.IGNORE_CASE).find(pick.optString("price"))
        if (m != null) {
            val n = m.groupValues[1].replace(",", "").toDoubleOrNull()
            if (n != null && n > 0.0) return Math.round(n * 100.0)
        }
        return 34900L
    }

    /** Marks a lead's demo won once. A second tap returns the same deal with no new event. */
    fun markWon(ws: JSONObject, leadRef: String?, now: Long): JSONObject? {
        val lead = findLead(ws, leadRef) ?: return null
        val deals = ensureDeals(ws)
        val key = leadKey(lead)
        for (i in 0 until deals.length()) {
            val d = deals.optJSONObject(i) ?: continue
            if (d.optString("leadId") == key || d.optString("lead").equals(lead.optString("name"), ignoreCase = true)) return d
        }
        val id = "deal-${key}"
        val sold = clean(lead.optString("service").ifBlank { "Website" }, 100).ifBlank { "Website" }
        val priceCents = priceCentsForService(ws, sold)
        val deal = JSONObject()
            .put("id", id)
            .put("leadId", key)
            .put("lead", clean(lead.optString("name"), 140))
            .put("sold", sold)
            .put("priceCents", priceCents)
            .put("wonAt", now)
            .put("status", STATUS_WON)
            .put("invoiceStatus", INVOICE_NONE)
            .put("paymentLink", "")
            .put("paymentLinkId", "")
            .put("invoiceSentAt", 0L)
            .put("paidAt", 0L)
            .put("paidCents", JSONObject.NULL)
            .put("lostAt", 0L)
            .put("lastError", "")
            .put("lastCheckedAt", 0L)
        deals.put(deal)
        LrwEvents.add(ws, deal.optString("lead"), "deal_won", "ok", priceCents, ref = "deal:$id:won", now = now)
        return deal
    }

    /** Returns Pair(deal, error). Lost after paid is refused. A repeated loss adds no new event. */
    fun markLost(ws: JSONObject, dealRef: String?, now: Long): Pair<JSONObject?, String> {
        val deal = findDeal(ws, dealRef) ?: return Pair(null, "That deal was not found.")
        if (deal.optString("status") == STATUS_PAID) return Pair(deal, "This deal is already paid, so it cannot be marked lost.")
        if (deal.optString("status") == STATUS_LOST) return Pair(deal, "")
        deal.put("status", STATUS_LOST)
        deal.put("lostAt", now)
        deal.put("lastError", "")
        LrwEvents.add(ws, deal.optString("lead"), "deal_lost", "ok", deal.optLong("priceCents", 0L), ref = "deal:${deal.optString("id")}:lost", now = now)
        return Pair(deal, "")
    }

    /** Stores a real Stripe Payment Link object on the deal. No link is invented. */
    fun applyPaymentLink(ws: JSONObject, dealRef: String?, linkId: String, url: String, active: Boolean, now: Long): Pair<JSONObject?, String> {
        val deal = findDeal(ws, dealRef) ?: return Pair(null, "That deal was not found.")
        if (deal.optString("status") == STATUS_PAID) return Pair(deal, "This deal is already paid.")
        if (deal.optString("status") == STATUS_LOST) return Pair(deal, "This deal is marked lost, so no payment link was made.")
        val id = clean(linkId, 120)
        val u = clean(url, 500)
        if (id.isEmpty() || u.isEmpty()) return Pair(deal, "Stripe did not return a payment link URL.")
        if (deal.optString("paymentLinkId") == id && deal.optString("paymentLink") == u) return Pair(deal, "")
        deal.put("paymentLinkId", id)
        deal.put("paymentLink", u)
        deal.put("status", STATUS_INVOICE_SENT)
        deal.put("invoiceStatus", if (active) INVOICE_UNPAID else INVOICE_EXPIRED)
        if (deal.optLong("invoiceSentAt", 0L) <= 0L) deal.put("invoiceSentAt", now)
        deal.put("lastError", "")
        deal.put("lastCheckedAt", now)
        LrwEvents.add(ws, deal.optString("lead"), "invoice_sent", "ok", deal.optLong("priceCents", 0L), ref = "deal:${deal.optString("id")}:invoice_sent", now = now)
        return Pair(deal, "")
    }

    /**
     * Applies real Stripe reads for one deal: GET payment_link (active) and
     * GET checkout/sessions?payment_link=... (payment_status, amount_total, created).
     * Paid is set only when a matching Checkout Session says payment_status == paid.
     */
    fun applyStripeRead(ws: JSONObject, dealRef: String?, link: JSONObject?, sessions: JSONArray?, now: Long): LrwDealReadResult {
        val deal = findDeal(ws, dealRef) ?: return LrwDealReadResult(false, "That deal was not found.")
        if (deal.optString("status") == STATUS_PAID) return LrwDealReadResult(true, deal = deal, alreadyPaid = true, invoiceStatus = INVOICE_PAID)
        val linkId = deal.optString("paymentLinkId")
        if (linkId.isBlank()) return LrwDealReadResult(false, "This deal has no Stripe payment link yet.", deal = deal, invoiceStatus = deal.optString("invoiceStatus"))
        if (link == null || clean(link.optString("id"), 120) != linkId) {
            return LrwDealReadResult(false, "Stripe returned a different payment link than the one stored on this deal.", deal = deal, invoiceStatus = deal.optString("invoiceStatus"))
        }
        if (!link.has("active") || link.isNull("active") || (link.opt("active") !is Boolean)) {
            return LrwDealReadResult(false, "Stripe did not say whether this payment link is active.", deal = deal, invoiceStatus = deal.optString("invoiceStatus"))
        }
        if (sessions == null) return LrwDealReadResult(false, "Stripe returned an unreadable checkout session list.", deal = deal, invoiceStatus = deal.optString("invoiceStatus"))
        var paidRow: JSONObject? = null
        for (i in 0 until sessions.length()) {
            val s = sessions.optJSONObject(i) ?: continue
            if (clean(s.optString("payment_link"), 120) != linkId) continue
            if (s.optString("payment_status").lowercase() != "paid") continue
            if (paidRow == null || s.optLong("created", 0L) < paidRow.optLong("created", 0L)) paidRow = s
        }
        if (paidRow != null) {
            if (!paidRow.has("amount_total") || paidRow.isNull("amount_total")) {
                return LrwDealReadResult(false, "Stripe marked a payment paid but returned no amount.", deal = deal, invoiceStatus = deal.optString("invoiceStatus"))
            }
            val cents = paidRow.optLong("amount_total", -1L)
            if (cents < 0L) return LrwDealReadResult(false, "Stripe marked a payment paid but returned no amount.", deal = deal, invoiceStatus = deal.optString("invoiceStatus"))
            val paidAt = if (paidRow.optLong("created", 0L) > 0L) paidRow.optLong("created", 0L) * 1000L else now
            val paymentId = clean(paidRow.optString("payment_intent"), 120).ifBlank { clean(paidRow.optString("id"), 120) }.ifBlank { linkId }
            deal.put("status", STATUS_PAID)
            deal.put("invoiceStatus", INVOICE_PAID)
            deal.put("paidAt", paidAt)
            deal.put("paidCents", cents)
            deal.put("lastError", "")
            deal.put("lastCheckedAt", now)
            val event = LrwEvents.add(ws, deal.optString("lead"), "invoice_paid", "paid", cents, ref = "stripe:$paymentId", now = now)
            return LrwDealReadResult(true, deal = deal, changed = true, paid = true, invoiceStatus = INVOICE_PAID, event = event)
        }
        val before = deal.optString("invoiceStatus")
        val active = link.optBoolean("active", true)
        deal.put("invoiceStatus", if (!active) INVOICE_EXPIRED else INVOICE_UNPAID)
        deal.put("lastError", "")
        deal.put("lastCheckedAt", now)
        if (deal.optLong("invoiceSentAt", 0L) > 0L && (deal.optString("status") == STATUS_WON || deal.optString("status") == STATUS_INVOICE_SENT)) deal.put("status", STATUS_INVOICE_SENT)
        return LrwDealReadResult(true, deal = deal, changed = before != deal.optString("invoiceStatus"), invoiceStatus = deal.optString("invoiceStatus"))
    }

    fun unpaidSince(deal: JSONObject): Long = deal.optLong("invoiceSentAt", 0L).coerceAtLeast(0L).takeIf { it > 0L } ?: deal.optLong("wonAt", 0L).coerceAtLeast(0L)

    fun unpaidAgeLine(deal: JSONObject, now: Long): String {
        val since = unpaidSince(deal)
        val ageMs = if (since > 0L) (now - since).coerceAtLeast(0L) else 0L
        val days = ageMs / DAY_MS
        return if (days < 1L) "Unpaid for less than a day" else "Unpaid for $days ${if (days == 1L) "day" else "days"}"
    }

    /** Deals with an unpaid invoice, oldest unpaid first. */
    fun unpaidList(ws: JSONObject, now: Long): List<JSONObject> {
        val deals = ensureDeals(ws)
        val rows = mutableListOf<JSONObject>()
        for (i in 0 until deals.length()) {
            val d = deals.optJSONObject(i) ?: continue
            if (d.optString("invoiceStatus") != INVOICE_UNPAID) continue
            if (d.optString("paymentLinkId").isBlank()) continue
            if (d.optString("status") == STATUS_PAID || d.optString("status") == STATUS_LOST) continue
            rows.add(d)
        }
        return rows.sortedWith(compareBy<JSONObject> { unpaidSince(it) }.thenBy { it.optString("id") })
    }

    fun invoiceFollowUpSubject(deal: JSONObject): String {
        val sold = clean(deal.optString("sold"), 100).ifBlank { "your invoice" }
        val lead = clean(deal.optString("lead"), 140).ifBlank { "you" }
        return "Invoice reminder: $sold for $lead".take(160)
    }

    fun invoiceFollowUpText(deal: JSONObject): String {
        val lead = clean(deal.optString("lead"), 140).ifBlank { "your business" }
        val sold = clean(deal.optString("sold"), 100).ifBlank { "a simple website" }
        val price = money(deal.optLong("priceCents", 0L))
        val link = clean(deal.optString("paymentLink"), 500)
        return "Hi $lead,\n\nJust following up on the $price payment link for $sold: $link\n\nIf you have already paid, thank you and please ignore this note. If a short call would help, reply to this email and I will make time.\n\nIf you would rather not hear from me, reply stop and I will not write again."
    }

    /** One deterministic invoice reminder draft per deal, sent through the piece 51 follow-up route. */
    fun ensureInvoiceFollowUpDraft(ws: JSONObject, deal: JSONObject, original: JSONObject, now: Long): JSONObject {
        val id = "invoice-followup-${deal.optString("id")}"
        LrwOutreach.findDraft(ws, id)?.let { return it }
        val drafts = ws.optJSONArray("drafts") ?: JSONArray().also { ws.put("drafts", it) }
        val draft = JSONObject()
            .put("id", id)
            .put("lead", clean(deal.optString("lead"), 140))
            .put("from", original.optString("from"))
            .put("to", original.optString("to"))
            .put("subject", invoiceFollowUpSubject(deal))
            .put("text", invoiceFollowUpText(deal))
            .put("status", "pending")
            .put("createdAt", now)
            .put("contactRoute", original.optString("contactRoute"))
            .put("contactType", original.optString("contactType"))
            .put("followUp", true)
            .put("followUpIndex", 0)
            .put("invoiceFollowUp", true)
            .put("dealId", deal.optString("id"))
        drafts.put(draft)
        return draft
    }

    fun recordInvoiceFollowUpSent(ws: JSONObject, deal: JSONObject, draft: JSONObject, sentFrom: String, at: Long): JSONObject? {
        draft.put("status", "sent")
        draft.put("sentAt", at)
        draft.put("lastError", "")
        if (draft.optString("from").isBlank() && sentFrom.isNotBlank()) draft.put("from", clean(sentFrom, 200))
        return LrwEvents.add(ws, clean(deal.optString("lead"), 160), "follow_up_sent", "ok", ref = "draft:${draft.optString("id")}:send", now = at)
    }
}
