package com.corbin.pocketagent

import java.net.URI

/**
 * Pure rules that turn tool calls into plain human step rows (piece 26).
 * The tool name and raw JSON are never shown in the step label or result line.
 */
object StepRules {
    private fun clean(s: String): String = s.replace(Regex("\\s+"), " ").trim()

    private fun short(s: String, n: Int = 64): String {
        val c = clean(s)
        return if (c.length <= n) c else c.take(n - 1).trimEnd() + "…"
    }

    /** Turns a URL into something like "insa.com menu" or "example.com". */
    fun pageLabel(url: String): String {
        val raw = url.trim().ifBlank { return "page" }
        return try {
            val u = URI(raw)
            val host = (u.host ?: raw).removePrefix("www.")
            val parts = (u.path ?: "").split("/").map { it.trim() }.filter { it.isNotEmpty() }
            val last = parts.lastOrNull()?.substringBeforeLast(".")?.replace('-', '_')?.replace('_', ' ')?.replace('+', ' ')?.trim()
            if (last.isNullOrBlank()) host else "$host ${short(last, 32)}"
        } catch (e: Exception) {
            short(raw.removePrefix("https://").removePrefix("http://"), 48)
        }
    }

    /** If the URL is a web search, returns the plain search words; else null. */
    fun searchQuery(url: String): String? {
        return try {
            val u = URI(url.trim())
            val host = (u.host ?: "").lowercase()
            val q = when {
                host.contains("google.") && (u.path ?: "").contains("/search") -> queryParam(u.query, "q")
                host.contains("bing.com") && (u.path ?: "").contains("/search") -> queryParam(u.query, "q")
                host.contains("duckduckgo.com") -> queryParam(u.query, "q")
                host.contains("youtube.com") && (u.path ?: "").contains("/results") -> queryParam(u.query, "search_query")
                else -> null
            }
            q?.let { clean(it) }?.takeIf { it.isNotEmpty() }
        } catch (e: Exception) {
            null
        }
    }

    private fun queryParam(query: String?, name: String): String? {
        if (query.isNullOrBlank()) return null
        for (pair in query.split("&")) {
            val i = pair.indexOf('=')
            if (i > 0 && pair.substring(0, i) == name) {
                return try { java.net.URLDecoder.decode(pair.substring(i + 1), "UTF-8") } catch (e: Exception) { pair.substring(i + 1) }
            }
        }
        return null
    }

    private fun helperName(value: String): String {
        val c = clean(value)
        if (c.isEmpty()) return ""
        val m = Regex("(?i)^helper[\\s_-]*(\\d+)$").matchEntire(c)
        if (m != null) return "Helper " + m.groupValues[1]
        return if (c.startsWith("helper", ignoreCase = true)) "Helper" + c.substring(6) else c
    }

    /** Plain helper call line, shared by the tool row and helper card rows. */
    fun helperLabel(name: String, brief: String): String {
        val who = helperName(name).ifBlank { "a helper" }
        val what = short(brief, 70)
        return if (what.isBlank()) "Asking $who to help" else "Asking $who to $what"
    }

    /** Model thinking is a short plain line. Raw JSON is never shown. */
    fun thinkingLine(value: Any?): String {
        var s = CleanText.cleanVisible(value?.toString().orEmpty()).trim()
        if (s.isEmpty()) return ""
        if (s.startsWith("{") || s.startsWith("[")) {
            val parsed = runCatching { org.json.JSONObject(s) }.getOrNull() ?: return ""
            s = parsed.optString("thinking", "").ifBlank { parsed.optString("reason", "") }
                .ifBlank { parsed.optString("text", "") }.ifBlank { parsed.optString("summary", "") }
        }
        s = short(s, 90)
        return if (s.startsWith("{") || s.startsWith("[")) "" else s
    }

    private fun commandText(a: org.json.JSONObject): String {
        val said = listOf("description", "purpose", "what", "title", "label")
            .map { a.optString(it, "").trim() }.firstOrNull { it.isNotEmpty() }.orEmpty()
        if (said.isNotEmpty()) return short(said, 70)
        return listOf("command", "cmd", "script", "line").map { a.optString(it, "").trim() }
            .firstOrNull { it.isNotEmpty() }?.let { short(it, 70) }.orEmpty()
    }

    /** Plain human step title. Never shows raw JSON. */
    fun label(call: ToolCall): String {
        val a = call.args
        fun s(vararg names: String): String {
            for (n in names) {
                val v = a.optString(n, "").trim()
                if (v.isNotEmpty()) return v
            }
            return ""
        }
        return when (call.name) {
            "open_url" -> {
                val url = s("url")
                val q = searchQuery(url)
                if (q != null) "Searching the web for ${short(q)}"
                else "Opening ${pageLabel(url)}"
            }
            "read_page" -> "Reading the page"
            "click" -> "Tapping ${short(s("target", "text"), 44)}"
            "type_into" -> "Typing into ${short(s("field", "name"), 40)}"
            "scroll" -> "Scrolling the page"
            "wait_for" -> if (s("text").isNotEmpty()) "Waiting for ${short(s("text"), 40)}" else "Waiting for the page"
            "go_back" -> "Going back a page"
            "describe_screen" -> "Looking at the page"
            "upload_file" -> "Uploading the file ${short(s("path", "name"), 40)}"
            "spawn_agent" -> helperLabel(s("name", "helper", "agent"), s("brief", "task", "prompt"))
            "send_message" -> "Sending a message to ${helperName(s("to", "name")).ifBlank { "the team" }}"
            "read_inbox" -> "Waiting for the team"
            "plan_run" -> {
                val h = a.optInt("helpers", a.optInt("helper_count", 3))
                val st = a.optInt("steps", a.optInt("step_count", 12))
                s("summary", "plan").ifBlank { "Planning the job: up to $h helper${if (h == 1) "" else "s"} and $st steps" }
            }
            "final_answer" -> "Writing the final answer"
            "delegate_to_bot" -> {
                val who = short(s("bot", "name", "agent", "to").ifBlank { "another bot" }, 40)
                val what = short(s("task", "brief", "piece"), 70)
                if (what.isBlank()) "Asking $who to help" else "Asking $who to $what"
            }
            "join_delegations" -> "Waiting for the other bots"
            "peer_bot" -> {
                if (s("action").equals("list", true) || s("bot", "name", "target").isBlank()) "Checking on the other bots"
                else "Checking on ${short(s("bot", "name", "target").ifBlank { "another bot" }, 40)}"
            }
            "remember" -> "Saving a note"
            "recall" -> "Checking saved notes"
            "make_file" -> "Writing the file ${short(s("name", "file").ifBlank { "file" }, 60)}"
            "run_command", "run_shell", "shell", "terminal", "command" -> {
                val what = commandText(a)
                if (what.isBlank()) "Running a command" else "Running $what"
            }
            "cloud_run" -> "Running the cloud computer"
            "make_video" -> {
                val prompt = short(s("prompt", "text", "description"), 44)
                if (s("source", "image").isNotEmpty()) "Turning the picture into a video: $prompt" else "Making the video: $prompt"
            }
            "make_image" -> {
                val prompt = short(s("prompt", "text", "description"), 44)
                if (s("source", "image").isNotEmpty()) "Editing the picture: $prompt" else "Making the picture: $prompt"
            }
            "write_file" -> "Writing a note: ${short(s("name").ifBlank { "file" }, 44)}"
            "list_files" -> "Listing the files"
            "share_file" -> "Sharing ${short(s("name").ifBlank { "a file" }, 40)}"
            "attach_files" -> "Opening the file picker"
            "notify" -> "Sending a notification"
            "ask" -> "Asking Corbin"
            "set_clock_alarm" -> ClockAlarmRules.stepLabelFor(a)
            "set_timer", "add_timer" -> "Setting a timer: ${short(s("what"), 40)}"
            "list_timers" -> "Checking timers"
            "cancel_timer", "delete_timer" -> "Cancelling a timer"
            "schedule_job" -> "Scheduling a job: ${short(s("what"), 40)}"
            "booking_fill" -> "filling your booking details"
            "payment_use" -> "filling payment details (hidden)"
            "vault_use" -> {
                val site = short(s("site", "name", "query", "entry"), 44)
                val user = short(s("username", "user"), 50)
                when {
                    site.isBlank() -> "signing in with a saved login"
                    user.isBlank() -> "signing in to $site"
                    else -> "signing in to $site as $user"
                }
            }
            "read_screen" -> "Reading the phone screen"
            "tap_text" -> "Tapping: ${short(s("text"), 44)}"
            "tap_xy" -> "Tapping the phone screen"
            "swipe" -> "Swiping the phone screen"
            "back" -> "Going back on the phone"
            "home" -> "Going to the phone home screen"
            "recents" -> "Opening recent apps"
            "open_app" -> "Opening the app: ${short(s("name"), 36)}"
            "gmail_search" -> "Searching mail for: ${short(s("query"), 40)}"
            "gmail_read" -> "Reading an email"
            "gmail_send", "gmail_draft" -> "Writing an email"
            "calendar_list" -> "Checking the calendar"
            "calendar_create", "calendar_update", "calendar_delete" -> "Updating the calendar"
            "gcal_list" -> "Checking Google Calendar"
            "gcal_create", "gcal_update", "gcal_delete" -> "Updating Google Calendar"
            "drive_list", "drive_search", "drive_read", "drive_download", "drive_upload", "drive_create_folder", "drive_share_link" -> "Checking Google Drive"
            "search_contacts" -> "Searching contacts"
            "send_sms" -> "Writing a text message"
            "open_sms_draft", "share_message" -> "Opening a share option"
            "create_task" -> "Saving a background task"
            "list_tasks", "task_history" -> "Checking background tasks"
            "pause_task", "resume_task", "run_task_now", "delete_task" -> "Changing a background task"
            "cloud_run" -> "Running the cloud computer"
            "github_list_repos", "github_read_file", "github_list_issues", "github_read_issue", "github_read_pull",
            "github_create_issue", "github_comment", "github_close_issue" -> "Checking GitHub"
            "mcp_call", "mcp_list_tools" -> "Calling a connected tool"
            "use_skill" -> "Using the skill: ${short(s("name", "skill"), 36)}"
            "save_skill" -> "Saving a skill"
            "list_skills" -> "Checking skills"
            "read_sheet" -> "Reading the spreadsheet"
            "summarize_sheet" -> "Summarising the spreadsheet"
            "read_image" -> "Looking at the picture"
            "extract_text" -> "Reading text from the picture"
            "request_payment" -> "Asking for payment approval"
            "web_search" -> "Searching the web for ${short(s("query", "q"), 58)}".trim()
            "stripe_payment_link" -> "Asking approval for a payment link: ${short(s("amount", "price"), 12)} for ${short(s("description", "what"), 36)}"
            "stripe_list_payments" -> "Checking recent Stripe payments"
            "stripe_get_payment" -> "Reading Stripe payment ${short(s("id", "payment_id", "payment_intent"), 28)}"
            "stripe_refund" -> "Asking approval to refund ${short(s("amount"), 12)} on ${short(s("payment_intent", "payment_id", "id"), 28)}"
            "mail_inbox" -> "Reading Rook's inbox"
            "mail_read" -> "Reading an email"
            "mail_draft" -> "Writing a mail draft to ${short(s("to", "recipient"), 30)}"
            "mail_send" -> "Asking approval to send email to ${short(s("to", "recipient"), 30)}"
            "lrw_workspace_read" -> "Reading Local Reach Workshop memory"
            "lrw_save_lead" -> "Saving lead ${short(s("name", "business"), 40)}"
            "lrw_make_demo" -> "Building a demo page for ${short(s("lead", "business", "name"), 40)}"
            "lrw_open_demo" -> "Opening the demo page ${short(s("file", "name", "lead"), 40)}"
            "lrw_save_draft" -> "Writing an outreach draft for ${short(s("subject"), 40)}"
            "lrw_note" -> "Updating workshop notes"
            else -> if (call.name.isNotBlank()) "Working on ${short(call.name, 40)}" else "Working on the next step"
        }
    }

    // Piece 57: first-person progress notes. One short lower-case sentence, no machine text.
    private val TOOL_WORDS = Regex("(?i)\\b(web_search|open_url|read_page|delegate_to_bot|spawn_agent|read_inbox|join_delegations|write_file|make_file|make_image|make_video|run_command|run_shell|tool|args)\\b")
    private val PATH_TEXT = Regex("""(^|\s)(?:/[\w.-]+){2,}|[A-Za-z]:\\""")

    fun cleanNote(value: Any?, max: Int = 100): String {
        var s = CleanText.cleanVisible(value?.toString().orEmpty()).trim()
        if (s.isEmpty() || s.startsWith("{") || s.startsWith("[")) return ""
        if (TOOL_WORDS.containsMatchIn(s) || s.contains(Regex("(?i)delegat")) || s.contains(Regex("(?i)https?://")) || PATH_TEXT.containsMatchIn(s)) return ""
        s = clean(s).take(max).trim().trim('"', '\'').trimEnd('.', '!', '?')
        if (s.isEmpty() || s.contains("{") || s.contains("}")) return ""
        return s.lowercase()
    }

    fun noteOf(call: ToolCall): String {
        val v: Any? = call.note.ifBlank { "" }
        return cleanNote(v)
    }

    private fun helperWho(value: String): String = helperName(value).lowercase()

    private fun plainTask(value: String, max: Int = 64): String {
        var s = value.trim().lineSequence().firstOrNull().orEmpty()
        s = s.replace(Regex("(?i)https?://\\S+"), "")
            .replace(Regex("(?i)\\b(?:search|open|read|use|call)\\b\\s+(?:with|first|the|web_search|open_url)\\b.*$"), "").trim()
        if (s.isEmpty() || TOOL_WORDS.containsMatchIn(s) || PATH_TEXT.containsMatchIn(s) || s.contains("{") || s.contains("}") || s.contains(Regex("(?i)delegat"))) return ""
        s = clean(s.replace(Regex("(?i)^(?:to\\s+)?"), "")).take(max).lowercase()
        return s
    }

    /** Fallback note built from the tool only when the model gives no note. Reads like a person. */
    fun progressNote(call: ToolCall): String {
        val a = call.args
        fun v(vararg names: String): String {
            for (n in names) { val x = a.optString(n, "").trim(); if (x.isNotEmpty()) return x }
            return ""
        }
        if (call.name in WebActions.WEB_TOOLS) {
            val map = HashMap<String, String>()
            for (k in a.keys()) { val x = a.opt(k); if (x is String || x is Number || x is Boolean) map[k] = x.toString() }
            return WebActions.narration(call.name, map)
        }
        return when (call.name) {
            "spawn_agent" -> {
                val who = helperWho(v("name", "helper", "agent"))
                val what = plainTask(v("brief", "task", "prompt"))
                when {
                    who.isNotEmpty() && what.isNotEmpty() -> "i'm asking $who to $what"
                    who.isNotEmpty() -> "i'm asking $who to help with that"
                    else -> "i'm asking a helper to help with that"
                }
            }
            "delegate_to_bot" -> {
                val who = helperWho(v("bot", "name", "agent")).ifBlank { "the other bot" }
                val what = plainTask(v("task", "brief", "piece"))
                if (what.isNotEmpty()) "i'm asking $who to $what" else "i'm asking $who to help with that"
            }
            "read_inbox", "join_delegations" -> "checking on the helpers now"
            "peer_bot" -> "checking on the other bots now"
            "send_message" -> "passing a note to the team"
            "web_search", "open_url", "read_page", "describe_screen", "click", "type_into", "scroll", "wait_for", "go_back", "search_contacts" -> "looking that up"
            "make_file", "write_file", "lrw_save_draft", "lrw_make_demo", "mail_draft" -> "writing this up for you"
            "remember", "lrw_note", "lrw_save_lead" -> "saving that"
            "make_image" -> "making that picture for you"
            "make_video" -> "making the clip now, this takes a minute"
            "open_file" -> "opening that for you"
            "ask" -> "i need one quick answer from you"
            else -> "working on that"
        }
    }

    /** Group used by the merge rule: consecutive calls in one group get one note. */
    fun noteGroup(call: ToolCall): String {
        val a = call.args
        fun v(vararg names: String): String {
            for (n in names) { val x = a.optString(n, "").trim(); if (x.isNotEmpty()) return x }
            return ""
        }
        return when (call.name) {
            "web_search", "open_url", "read_page", "describe_screen", "click", "type_into", "scroll", "wait_for", "go_back", "search_contacts" -> "web"
            "spawn_agent" -> "helper:" + helperWho(v("name", "helper", "agent")).ifBlank { "helper" }
            "delegate_to_bot" -> "helper:" + helperWho(v("bot", "name", "agent")).ifBlank { "other" }
            "read_inbox", "join_delegations" -> "helper:inbox"
            "peer_bot" -> "helper:peer"
            "send_message" -> "helper:message"
            "make_file", "write_file", "lrw_save_draft", "lrw_make_demo", "mail_draft" -> "write"
            else -> "tool:" + call.name
        }
    }

    fun helperReport(text: String): String {
        val raw = text.trim()
        if (raw.isEmpty() || raw.startsWith("No hand-offs") || raw.startsWith("No matching hand-offs")) return ""
        val partials = ArrayList<Pair<String, String>>()
        val pRe = Regex("(?i)From\\s+(helper[\\s_-]*\\d+):\\s*Helper '[^']+' returned a PARTIAL result(?:\\s*\\(([^)]*)\\))?")
        for (pm in pRe.findAll(raw)) {
            val whoP = helperWho(pm.groupValues[1]).ifBlank { clean(pm.groupValues[1]).take(20).lowercase() }
            val why = pm.groupValues[2].lowercase()
            val what = if (why.contains("provider error")) "stopped on a provider error" else if (why.contains("time")) "ran out of time" else "stopped early"
            if (partials.none { it.first == whoP }) partials.add(whoP to what)
        }
        if (partials.isNotEmpty()) {
            val names = partials.map { it.first }
            val whos = when (names.size) { 1 -> names[0]; 2 -> "${names[0]} and ${names[1]}"; else -> names.dropLast(1).joinToString(", ") + " and " + names.last() }
            val kinds = partials.map { it.second }.distinct()
            val what = if (kinds.size == 1) kinds[0] else "stopped early"
            return "$whos $what, so i used what ${if (names.size == 1) "it" else "they"} already found"
        }
        var who = ""
        var body = ""
        val from = Regex("(?i)From\\s+(helper[\\s_-]*\\d+|[A-Za-z0-9 _-]{2,30}):\\s*([^\\n]+)").find(raw)
        if (from != null) {
            who = helperWho(from.groupValues[1])
            body = from.groupValues[2]
        } else {
            val joined = Regex("\\[\\d+\\]\\s*([^—\\n-]+?)\\s*[—-]\\s*(?:done|failed|timeout)[^\\n]*\\n+([^\\n]+)").find(raw)
            if (joined != null) {
                who = helperWho(joined.groupValues[1]).ifBlank { clean(joined.groupValues[1]).take(30).lowercase() }
                body = joined.groupValues[2]
            }
        }
        if (body.isEmpty()) return ""
        if (body.contains("PARTIAL result", ignoreCase = true)) {
            val why = if (body.contains("provider error", ignoreCase = true)) "stopped on a provider error" else "stopped early"
            return if (who.isNotEmpty()) "$who $why, so i used what it already found" else "a helper $why, so i used what it already found"
        }
        body = body.replace(Regex("(?i)^Helper '[^']+'\\s+(?:finished(?: after a retry with a different query)?|reached its step cap[^:]*):\\s*"), "")
        body = body.replace(Regex("(?i)https?://\\S+"), "").replace(Regex("(?i)\\bLink:\\s*"), "").replace(Regex("^\\s*[-*]\\s*"), "").trim()
        val first = body.split(Regex("(?<=[.!?])\\s+")).firstOrNull().orEmpty()
        val sentence = cleanNote(first, 92)
        if (sentence.isEmpty()) return ""
        return if (who.isNotEmpty()) "$who says $sentence" else "the helpers say $sentence"
    }

    /** Person-voice note for a step result: helper report, missing helper, or a plain setback. */
    fun resultNote(call: ToolCall, ok: Boolean, text: String, helperFallback: Boolean = false): String {
        val raw = text
        val helperTool = call.name in listOf("spawn_agent", "delegate_to_bot", "read_inbox", "join_delegations", "send_message")
        val missing = helperTool && (helperFallback || Regex("(?i)helpers are not available|no active bot named|not available here|no helper|helpers are off").containsMatchIn(raw))
        if (missing) return "no helper for that, i'll do it"
        if (call.name == "make_image") return if (ok) "" else "the picture did not work"
        if (call.name == "spawn_agent") return if (ok) "" else "that helper didn't work, so i'll do it"
        if (helperTool) {
            if (call.name == "send_message") return ""
            if (!ok) return "the helper didn't come back with an answer, so i'll do it"
            if (raw.startsWith("Started hand-off")) return ""
            val report = helperReport(raw)
            if (report.isNotEmpty()) return report
            if (call.name == "read_inbox" || call.name == "join_delegations") return "the helpers are back and i have their answers"
            return ""
        }
        if (!ok && (raw.contains("consent wall", ignoreCase = true) || raw.contains("cookie accept", ignoreCase = true) || raw.contains("cookie wall", ignoreCase = true))) return "that shop's site wanted a cookie accept, i skipped it"
        if (call.name == "open_url" && ok && (raw.contains("read the print view instead", ignoreCase = true) || raw.contains("cookie accept", ignoreCase = true))) return "that shop's site wanted a cookie accept, so i read its print view instead"
        if (!ok) return "that hit a wall, so i'm trying another way"
        return ""
    }

    /** Plain helper ask note for team rows. Never says delegating. */
    fun helperAskNote(name: String, brief: String): String {
        val who = helperWho(name).ifBlank { "a helper" }
        val what = plainTask(brief)
        return if (what.isNotEmpty()) "i'm asking $who to $what" else "i'm asking $who to help with that"
    }

    /** Plain helper report note for team rows. Never pastes a blob or says delegating. */
    fun helperSayNote(name: String, ok: Boolean, line: String): String {
        if (!ok) return "that helper didn't work, so i'll do it"
        if (line.trim().startsWith("partial:", ignoreCase = true)) {
            val who = helperWho(name).ifBlank { "a helper" }
            return "$who stopped early, so i used what it already found"
        }
        val report = helperReport("From $name: $line")
        if (report.isNotEmpty()) return report
        return "the helpers are back and i have their answers"
    }

    /** Live merge gate for one run: one note per group and at most one note every three steps. */
    class NoteGate {
        private var index = -1
        private var lastGroup = ""
        private var lastEmitted = -99
        private var lastWasHelper = false
        private var current = ""

        private fun accept(call: ToolCall, text: String, force: Boolean): String {
            if (text.isEmpty()) return ""
            val group = noteGroup(call)
            val helper = group.startsWith("helper")
            if (!force && index > 0) {
                if (group == lastGroup) return ""
                if (!helper && !lastWasHelper && lastEmitted >= 0 && index - lastEmitted < 2) return ""
            }
            lastGroup = group
            lastEmitted = index
            lastWasHelper = helper
            return text
        }

        fun start(call: ToolCall): String {
            index++
            val text = noteOf(call).ifBlank { progressNote(call) }
            current = accept(call, text, false)
            return current
        }

        fun end(call: ToolCall, ok: Boolean, text: String, helperFallback: Boolean = false): String {
            val next = resultNote(call, ok, text, helperFallback)
            if (next.isEmpty()) return current
            if (current.isNotEmpty()) { current = next; return current }
            current = accept(call, next, true)
            return current
        }
    }

    data class NoteStep(val call: ToolCall, val ok: Boolean = true, val text: String = "", val helperFallback: Boolean = false)
    data class PlannedNote(val index: Int, val note: String)

    /** Pure note plan for a step list. Mirrors desktop Steps.planNotes exactly. */
    fun planNotes(steps: List<NoteStep>): List<PlannedNote> {
        val gate = NoteGate()
        val out = ArrayList<PlannedNote>()
        for (i in steps.indices) {
            val st = steps[i]
            gate.start(st.call)
            val end = gate.end(st.call, st.ok, st.text, st.helperFallback)
            if (end.isNotEmpty()) out.add(PlannedNote(i, end))
        }
        return out
    }

    fun isJsonText(text: String): Boolean {
        val s = text.trim()
        if (!s.startsWith("{") && !s.startsWith("[")) return false
        return runCatching { org.json.JSONObject(s) }.isSuccess || runCatching { org.json.JSONArray(s) }.isSuccess
    }

    /** Short plain line for JSON tool output. Never shows braces or field syntax. */
    fun jsonSummary(text: String): String {
        val s = text.trim()
        if (!s.startsWith("{") && !s.startsWith("[")) return ""
        if (s.startsWith("[")) {
            val arr = runCatching { org.json.JSONArray(s) }.getOrNull() ?: return ""
            return "Got a JSON list with ${arr.length()} item" + (if (arr.length() == 1) "" else "s") + "."
        }
        val obj = runCatching { org.json.JSONObject(s) }.getOrNull() ?: return ""
        val results = obj.optJSONArray("results")
        if (results != null) return "Found ${results.length()} result" + (if (results.length() == 1) "" else "s") + "."
        val items = obj.optJSONArray("items")
        if (items != null) return "Found ${items.length()} item" + (if (items.length() == 1) "" else "s") + "."
        val n = obj.length()
        return "Got a JSON object with $n field" + (if (n == 1) "" else "s") + "."
    }

    private fun failureReason(text: String): String {
        val line = text.lines().map { it.trim() }.firstOrNull { it.isNotEmpty() }.orEmpty()
        val s = line.removePrefix("Error:").removePrefix("error:").trim()
        if (s.startsWith("{") || s.startsWith("[")) return ""
        return short(s.substringAfterLast("failed: ", s), 80)
    }

    private fun countItems(text: String): Int {
        val lines = text.lines().map { it.trim() }.filter { it.isNotEmpty() }
        val bullets = lines.count { it.startsWith("- ") || it.startsWith("* ") || Regex("^\\d+[.)] ").containsMatchIn(it) }
        if (bullets >= 2) return bullets
        val listMatch = Regex("(?i)(?:found|shows?|lists?)\\s+(\\d+)\\s+(?:items?|results?|links?|messages?|files?|events?)").find(text)
        if (listMatch != null) return listMatch.groupValues[1].toIntOrNull() ?: 0
        return 0
    }

    /** One short result line after a step. Always readable, even when the step fails. */
    fun resultLine(tool: String, ok: Boolean, text: String): String {
        val t = text.trim()
        if (tool in WebActions.WEB_TOOLS) {
            val low = t.lowercase()
            if (!ok && (low.contains("i couldn't find") || low.contains("more than one") || low.contains("you said no") || low.contains("captcha") || low.contains("approval"))) {
                return t.removePrefix("Error: ").take(120)
            }
            if (ok) {
                if (t.startsWith("You signed in.")) return WebActions.SIGN_IN_DONE
                return WebActions.resultLine(tool, true, t)
            }
        }
        if (!ok) {
            if (tool == "make_image") return "The picture did not work."
            val low = t.lowercase()
            if (tool == "set_clock_alarm") return when {
                low.contains("what time") || low.contains("how long") || low.contains("alarm or a timer") -> "Need one more detail"
                low.contains("no clock app") -> "No Clock app for this"
                else -> "Clock app did not open"
            }
            val web = tool in setOf("open_url", "read_page", "click", "type_into", "scroll", "wait_for", "go_back", "describe_screen", "upload_file")
            if (web && (low.contains("consent wall") || low.contains("cookie accept") || low.contains("cookie wall"))) return "That shop's site wanted a cookie accept, i skipped it."
            val reason = failureReason(t)
            return when {
                low.contains("off in abliterated") || low.contains("abliterated mode:") -> "That is off in Abliterated mode."
                low.contains("approval") || low.contains("denied") || low.contains("cancel") -> "That step was cancelled."
                low.contains("no file") || low.contains("not found") -> "That file was not found."
                web && reason.isNotBlank() -> "That page failed: $reason"
                web -> "That page failed to load."
                reason.isNotBlank() -> reason
                else -> "That step failed."
            }
        }
        return when (tool) {
            "open_url" -> {
                val title = Regex("(?im)^TITLE:\\s*(.+)$").find(t)?.groupValues?.get(1)?.trim().orEmpty()
                val n = countItems(t)
                when {
                    n >= 2 -> "Found $n items"
                    title.isNotEmpty() -> "Page loaded: ${short(title, 44)}"
                    else -> "Page loaded"
                }
            }
            "read_page" -> {
                val n = countItems(t)
                if (n >= 2) "Found $n items on the page" else "Read the page"
            }
            "spawn_agent" -> "Helper started"
            "read_inbox" -> "Team results are in"
            "plan_run" -> "Plan saved"
            "final_answer" -> "Answer ready"
            "delegate_to_bot" -> "Got the other bot's answer"
            "join_delegations" -> "Joined the pieces"
            "peer_bot" -> "Checked on the other bot"
            "remember" -> "Saved"
            "recall" -> if (t.isBlank() || t.lowercase().contains("no saved")) "No saved notes yet" else "Checked saved notes"
            "run_command", "run_shell", "shell", "terminal", "command" -> "Command finished"
            "make_file" -> Regex("(?i)([\\w .-]+\\.(?:pdf|docx|csv|txt|md|xlsx|pptx))").find(t)?.groupValues?.get(1)?.let { "Made ${short(it, 36)}" } ?: "File made"
            "make_image" -> "Picture saved"
            "make_video" -> if (t.contains(VideoRules.NO_PROVIDER)) "No video provider set up" else if (t.startsWith("Error", true)) "Video did not start" else "Video job started"
            "write_file" -> "Note saved"
            "list_files" -> "Listed the files"
            "share_file" -> "Share sheet opened"
            "notify" -> "Notification sent"
            "ask" -> "Corbin answered"
            "set_clock_alarm" -> when {
                t.contains("Alarm set") -> "Alarm set in Clock app"
                t.contains("Timer set") -> "Timer set in Clock app"
                else -> "Set in Clock app"
            }
            "set_timer", "add_timer" -> "Timer set"
            "list_timers" -> "Checked the timers"
            "cancel_timer", "delete_timer" -> "Timer cancelled"
            "schedule_job" -> "Job scheduled"
            "gmail_search", "drive_list", "drive_search", "list_files" -> {
                val n = countItems(t)
                if (n >= 1) "Found $n items" else "Done"
            }
            "search_contacts" -> "Contacts checked"
            "use_skill" -> "Skill loaded"
            "read_sheet", "summarize_sheet" -> "Spreadsheet read"
            "read_image", "extract_text" -> "Picture read"
            "cloud_run" -> "Cloud task finished"
            "request_payment" -> "Approval card shown"
            "web_search" -> {
                val n = countItems(t)
                if (n >= 1) "Found $n results" else "Searched the web"
            }
            "stripe_payment_link" -> "Payment link made"
            "stripe_list_payments" -> "Checked recent payments"
            "stripe_get_payment" -> "Read the payment"
            "stripe_refund" -> "Refund made"
            "mail_inbox" -> "Inbox checked"
            "mail_read" -> "Read the email"
            "mail_draft" -> "Draft saved in Rook's inbox"
            "mail_send" -> "Email sent"
            "lrw_workspace_read" -> "Workshop notes read"
            "lrw_save_lead" -> "Lead saved"
            "lrw_make_demo" -> "Demo page built"
            "lrw_open_demo" -> "Demo page opened in the browser card"
            "lrw_save_draft" -> "Draft saved for approval"
            "lrw_note" -> "Workshop notes updated"
            else -> {
                val json = jsonSummary(t)
                if (json.isNotBlank()) json
                else {
                    val n = countItems(t)
                    if (n >= 2) "Found $n items" else "Done"
                }
            }
        }
    }
}
