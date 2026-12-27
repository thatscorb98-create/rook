package com.corbin.pocketagent

import org.json.JSONArray
import org.json.JSONObject

/** Result of one real send attempt. A waiting draft never writes a sent event. */
data class LrwOutreachResult(
    val ok: Boolean,
    val waiting: Boolean = false,
    val already: Boolean = false,
    val line: String = "",
    val event: JSONObject? = null
)

/**
 * Piece 51: approved outreach and follow-up loop rules shared by both platforms.
 * All schedule changes and events live in the workspace JSON, so old workspaces keep working.
 */
object LrwOutreach {
    const val DAY_MS = 24L * 60L * 60L * 1000L
    const val GAP_1_MS = 3L * DAY_MS
    const val GAP_2_MS = 7L * DAY_MS
    const val MAX_FOLLOW_UPS = 2
    const val STATE_ACTIVE = "active"
    const val STATE_PAUSED = "paused"
    const val STATE_STOPPED = "stopped"
    val STATES = listOf(STATE_ACTIVE, STATE_PAUSED, STATE_STOPPED)
    const val SORTER_UNCLEAR = "unclear"
    const val NO_ROUTE = "No message route is wired for this channel yet. Nothing was sent. The draft stays waiting."
    const val ALREADY_SENT = "This draft was already sent. Nothing was sent again."
    const val AUTO_SEND_OFF = "Auto-send follow-ups: Off. Each follow-up waits for your approval."
    const val AUTO_SEND_ON = "Auto-send follow-ups: On for this bot. Due follow-ups send without another approval."
    const val FOLLOW_UPS_TITLE = "Follow-up loop"

    private val emailRe = Regex("^[^@\\s]+@[^@\\s]+\\.[^@\\s]+$")

    fun validEmail(v: String?): Boolean = emailRe.matches((v ?: "").trim())

    fun noRouteLine(contactType: String?): String {
        val t = (contactType ?: "").trim()
        return if (t.isBlank()) NO_ROUTE else "No message route is wired for the $t channel yet. Nothing was sent. The draft stays waiting."
    }

    fun normalizeSorter(raw: String?): String {
        val s = (raw ?: "").trim().lowercase()
        return if (s in LrwEvents.SORTERS) s else ""
    }

    fun findLead(ws: JSONObject, ref: String?): JSONObject? {
        val key = (ref ?: "").trim()
        if (key.isEmpty()) return null
        val leads = ws.optJSONArray("leads") ?: return null
        for (i in 0 until leads.length()) {
            val l = leads.optJSONObject(i) ?: continue
            if (l.optString("id").equals(key, ignoreCase = true) || l.optString("name").equals(key, ignoreCase = true)) return l
        }
        return null
    }

    fun findDraft(ws: JSONObject, id: String?): JSONObject? {
        val key = (id ?: "").trim()
        if (key.isEmpty()) return null
        val drafts = ws.optJSONArray("drafts") ?: return null
        for (i in 0 until drafts.length()) {
            val d = drafts.optJSONObject(i) ?: continue
            if (d.optString("id") == key) return d
        }
        return null
    }

    fun leadKey(lead: JSONObject): String = lead.optString("id").ifBlank { LrwRules.slug(lead.optString("name")).ifBlank { "lead" } }

    fun latestSentDraft(ws: JSONObject, leadName: String): JSONObject? {
        val name = leadName.trim()
        if (name.isEmpty()) return null
        val drafts = ws.optJSONArray("drafts") ?: return null
        for (i in drafts.length() - 1 downTo 0) {
            val d = drafts.optJSONObject(i) ?: continue
            if (d.optString("status") == "sent" && d.optString("lead").equals(name, ignoreCase = true) && validEmail(d.optString("to"))) return d
        }
        return null
    }

    fun leadState(lead: JSONObject?): String = (lead?.optString("followUpState", "") ?: "").trim().lowercase()

    fun isStoppedByReply(lead: JSONObject?): Boolean {
        val s = normalizeSorter(lead?.optString("sorter"))
        return s == "interested" || s == "no"
    }

    fun isDue(lead: JSONObject?, now: Long): Boolean {
        if (lead == null) return false
        if (leadState(lead) != STATE_ACTIVE) return false
        if (isStoppedByReply(lead)) return false
        val due = lead.optLong("nextFollowUpAt", 0L)
        val count = lead.optInt("followUpCount", 0)
        return due > 0L && due <= now && count < MAX_FOLLOW_UPS
    }

    fun followUpSubject(original: JSONObject): String {
        val base = original.optString("subject").trim().ifBlank { "my note" }
        val s = "Following up: $base"
        return if (s.length <= 160) s else s.take(160)
    }

    fun followUpText(leadName: String, service: String?): String {
        val svc = (service ?: "").trim().ifBlank { "a simple website" }
        val who = leadName.trim().ifBlank { "your business" }
        return "Hi,\n\nJust following up on my note about $svc for $who. If a short call would help, reply to this email and I will make time.\n\nIf you would rather not hear from me, reply stop and I will not write again."
    }

    /** Reuses one deterministic draft row per lead and stage, so retries never add a second send. */
    fun ensureFollowUpDraft(ws: JSONObject, lead: JSONObject, original: JSONObject, stage: Int, now: Long): JSONObject {
        val id = "followup-${leadKey(lead)}-$stage"
        findDraft(ws, id)?.let { return it }
        val drafts = ws.optJSONArray("drafts") ?: JSONArray().also { ws.put("drafts", it) }
        val leadName = lead.optString("name")
        val draft = JSONObject()
            .put("id", id)
            .put("lead", leadName)
            .put("from", original.optString("from"))
            .put("to", original.optString("to"))
            .put("subject", followUpSubject(original))
            .put("text", followUpText(leadName, lead.optString("service", original.optString("service", ""))))
            .put("status", "pending")
            .put("createdAt", now)
            .put("contactRoute", original.optString("contactRoute"))
            .put("contactType", original.optString("contactType"))
            .put("followUp", true)
            .put("followUpIndex", stage)
        drafts.put(draft)
        return draft
    }

    /** Writes exactly one initial sent event and starts the 3-day then 7-day loop. */
    fun recordInitialSend(ws: JSONObject, draft: JSONObject, sentFrom: String, at: Long): JSONObject? {
        draft.put("status", "sent")
        draft.put("sentAt", at)
        draft.put("lastError", "")
        if (draft.optString("from").isBlank() && sentFrom.isNotBlank()) draft.put("from", sentFrom)
        val leadName = draft.optString("lead").ifBlank { draft.optString("to") }
        val ref = "draft:${draft.optString("id")}:send"
        val event = LrwEvents.add(ws, leadName, "email_sent", "ok", ref = ref, now = at)
        val lead = findLead(ws, draft.optString("lead"))
        if (lead != null) {
            lead.put("lastSendAt", at)
            lead.put("followUpStopReason", "")
            if (isStoppedByReply(lead)) {
                lead.put("followUpState", STATE_STOPPED)
                lead.put("nextFollowUpAt", 0L)
            } else {
                lead.put("followUpState", STATE_ACTIVE)
                lead.put("followUpCount", 0)
                lead.put("nextFollowUpAt", at + GAP_1_MS)
                LrwEvents.add(ws, lead.optString("name"), "follow_up_scheduled", "ok", ref = "followup-scheduled:${leadKey(lead)}:0", now = at)
            }
        }
        return event
    }

    /** Writes one follow_up_sent event, then schedules the 7-day gap or stops after two follow-ups. */
    fun recordFollowUpSent(ws: JSONObject, lead: JSONObject, draft: JSONObject, sentFrom: String, at: Long): JSONObject? {
        val stage = draft.optInt("followUpIndex", lead.optInt("followUpCount", 0) + 1).coerceIn(1, MAX_FOLLOW_UPS)
        draft.put("status", "sent")
        draft.put("sentAt", at)
        draft.put("lastError", "")
        if (draft.optString("from").isBlank() && sentFrom.isNotBlank()) draft.put("from", sentFrom)
        val ref = "draft:${draft.optString("id")}:send"
        val event = LrwEvents.add(ws, lead.optString("name"), "follow_up_sent", "ok", ref = ref, now = at)
        lead.put("lastSendAt", at)
        lead.put("followUpCount", stage)
        if (stage >= MAX_FOLLOW_UPS) {
            lead.put("followUpState", STATE_STOPPED)
            lead.put("nextFollowUpAt", 0L)
            lead.put("followUpStopReason", "two follow-ups sent")
            LrwEvents.add(ws, lead.optString("name"), "follow_up_stopped", "complete", ref = "followup-stopped:${leadKey(lead)}:complete", now = at)
        } else {
            lead.put("followUpState", STATE_ACTIVE)
            lead.put("followUpStopReason", "")
            lead.put("nextFollowUpAt", at + GAP_2_MS)
            LrwEvents.add(ws, lead.optString("name"), "follow_up_scheduled", "ok", ref = "followup-scheduled:${leadKey(lead)}:$stage", now = at)
        }
        return event
    }

    fun pause(ws: JSONObject, lead: JSONObject, at: Long): JSONObject? {
        if (leadState(lead) == STATE_PAUSED || leadState(lead) == STATE_STOPPED) return null
        lead.put("followUpState", STATE_PAUSED)
        lead.put("followUpStopReason", "paused")
        return LrwEvents.add(ws, lead.optString("name"), "follow_up_stopped", "paused", ref = "followup-stopped:${leadKey(lead)}:paused:$at", now = at)
    }

    fun resume(ws: JSONObject, lead: JSONObject, at: Long): JSONObject? {
        if (leadState(lead) != STATE_PAUSED) return null
        if (isStoppedByReply(lead) || lead.optInt("followUpCount", 0) >= MAX_FOLLOW_UPS) return null
        lead.put("followUpState", STATE_ACTIVE)
        lead.put("followUpStopReason", "")
        if (lead.optLong("nextFollowUpAt", 0L) <= 0L) lead.put("nextFollowUpAt", at + GAP_1_MS)
        return LrwEvents.add(ws, lead.optString("name"), "follow_up_scheduled", "resumed", ref = "followup-scheduled:${leadKey(lead)}:resume:$at", now = at)
    }

    fun stop(ws: JSONObject, lead: JSONObject, at: Long, reason: String = "stopped", outcome: String = "stopped", deterministicRef: Boolean = false): JSONObject? {
        val alreadyStopped = leadState(lead) == STATE_STOPPED && !deterministicRef
        lead.put("followUpState", STATE_STOPPED)
        lead.put("nextFollowUpAt", 0L)
        lead.put("followUpStopReason", reason)
        if (alreadyStopped) return null
        val ref = if (deterministicRef) "followup-stopped:${leadKey(lead)}:$outcome" else "followup-stopped:${leadKey(lead)}:$outcome:$at"
        return LrwEvents.add(ws, lead.optString("name"), "follow_up_stopped", outcome, ref = ref, now = at)
    }

    /** Stores the sorter on the lead, logs reply_received, and stops the loop on interested or no. */
    fun recordReply(ws: JSONObject, leadName: String, rawSorter: String, at: Long, ref: String = ""): JSONObject? {
        val sorter = normalizeSorter(rawSorter)
        if (sorter.isEmpty()) return null
        val lead = findLead(ws, leadName)
        if (lead != null) {
            lead.put("sorter", sorter)
            lead.put("lastReplyAt", at)
            lead.put("needsPerson", sorter == SORTER_UNCLEAR)
        }
        val event = LrwEvents.add(ws, leadName, "reply_received", sorter, sorter = sorter, ref = ref, now = at)
        if (lead != null && (sorter == "interested" || sorter == "no")) {
            stop(ws, lead, at, "reply_$sorter", "reply_$sorter", deterministicRef = true)
        }
        return event
    }

    fun autoSendLine(on: Boolean): String = if (on) AUTO_SEND_ON else AUTO_SEND_OFF

    fun stateLine(lead: JSONObject?): String {
        if (lead == null) return "Not started. Send an approved draft to start it."
        val last = lead.optLong("lastSendAt", 0L)
        val state = leadState(lead)
        if (last <= 0L && state.isBlank()) return "Not started. Send an approved draft to start it."
        return when (state) {
            STATE_PAUSED -> "Paused"
            STATE_STOPPED -> "Stopped" + when (lead.optString("followUpStopReason")) {
                "two follow-ups sent" -> " — two follow-ups sent"
                "reply_interested" -> " — reply was interested"
                "reply_no" -> " — reply was no"
                "stopped" -> " — stopped by you"
                else -> ""
            }
            STATE_ACTIVE -> "Active"
            else -> "Not started. Send an approved draft to start it."
        }
    }
}
