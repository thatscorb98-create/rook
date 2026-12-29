package com.corbin.pocketagent

/** One action claim found in a plain-text reply. expectedTools lists the real tools that can back it. */
data class ActionClaim(val word: String, val expectedTools: List<String>)

/**
 * Piece 41: refuses action claims that no tool result backs in the same turn.
 * Pure rules so the phone and desktop loops use the same narrow word list.
 */
object HonestActions {
    const val PLAIN_LINE = "I did not do that. My model did not run the step. Want me to try again?"

    // All real tools on the phone. Used only to match an explicit "set_clock_alarm ran" style claim.
    private val ALL_TOOLS = (
        "open_url,read_page,click,type_into,upload_file,scroll,wait_for,go_back,describe_screen," +
        "spawn_agent,send_message,read_inbox,delegate_to_bot,join_delegations,peer_bot,remember,recall," +
        "save_result,make_file,make_image,write_file,list_files,share_file,attach_files,notify,ask," +
        "set_clock_alarm,set_timer,add_timer,list_timers,cancel_timer,delete_timer,schedule_job," +
        "read_screen,tap_text,tap_xy,swipe,back,home,recents,open_app,read_sheet,summarize_sheet," +
        "read_image,extract_text,gmail_search,gmail_read,gmail_send,gmail_draft,calendar_list," +
        "calendar_create,calendar_update,calendar_delete,gcal_list,gcal_create,gcal_update,gcal_delete," +
        "drive_list,drive_search,drive_read,drive_download,drive_upload,drive_create_folder,drive_share_link," +
        "search_contacts,send_sms,open_sms_draft,share_message,create_task,list_tasks,pause_task," +
        "resume_task,run_task_now,delete_task,task_history,use_skill,save_skill,list_skills," +
        "github_list_repos,github_read_file,github_list_issues,github_read_issue,github_read_pull," +
        "github_create_issue,github_comment,github_close_issue,mcp_list_tools,mcp_call,request_payment," +
        "cloud_run,web_search,stripe_payment_link,stripe_list_payments,stripe_get_payment,stripe_refund," +
        "mail_inbox,mail_read,mail_draft,mail_send,lrw_workspace_read,lrw_save_lead,lrw_make_demo," +
        "lrw_open_demo,lrw_save_draft,lrw_note"
    ).split(",")

    private const val ANY = "*"

    private val PAST_WORDS = listOf(
        "sent", "created", "saved", "added", "deleted", "posted", "published", "emailed",
        "texted", "messaged", "opened", "wrote", "shared", "uploaded", "downloaded",
        "scheduled", "cancelled", "canceled", "closed", "commented", "updated", "removed", "refunded"
    )
    private val ACTION_WORDS = listOf("done", "set") + PAST_WORDS

    private val SENT_TOOLS = listOf("gmail_send", "mail_send", "send_sms", "send_message", "share_message", "share_file")
    private val CREATE_TOOLS = listOf(
        "make_file", "make_image", "write_file", "create_task", "calendar_create", "gcal_create",
        "github_create_issue", "stripe_payment_link", "save_skill", "drive_create_folder",
        "lrw_make_demo", "lrw_open_demo"
    )
    private val SAVE_TOOLS = listOf(
        "remember", "save_result", "save_skill", "write_file", "make_file", "make_image",
        "create_task", "gmail_draft", "mail_draft", "drive_download", "lrw_save_lead",
        "lrw_save_draft", "lrw_note"
    )
    private val ADD_TOOLS = listOf(
        "remember", "calendar_create", "gcal_create", "create_task", "make_file", "write_file",
        "save_skill", "lrw_save_lead"
    )
    private val DELETE_TOOLS = listOf(
        "calendar_delete", "gcal_delete", "delete_task", "cancel_timer", "delete_timer",
        "github_close_issue", "cancel_timer"
    )
    private val SHARE_TOOLS = listOf("share_file", "share_message", "drive_share_link")
    private val SCHEDULE_TOOLS = listOf(
        "schedule_job", "set_timer", "calendar_create", "gcal_create", "calendar_update",
        "gcal_update", "set_clock_alarm"
    )

    private val NEGATIVE = Regex(
        """\b(not|never|no|none|nothing|nobody|failed|unable|cannot|can't|couldn't|didn't|doesn't|don't|wasn't|weren't|hasn't|haven't|hadn't|won't|wouldn't|shouldn't|isn't|aren't|ain't)\b"""
    )
    private val OFFER = Regex(
        """\b(can|could|would|should|will|shall|may|might|must|want me to|like me to|let me|going to|gonna|happy to|able to|if you|whether|try to|trying to|to set|to send|to create|to save|to add|to delete|to post|to publish|to email|to open|to write|to share|to upload|to download|to schedule|to cancel|to close|to comment|to update|to remove|should i|do you want|need to)\b|'ll\b"""
    )
    private val SUCCESS_WORD = Regex("""\b(ran|called|invoked|used|completed|succeeded|worked|finished)\b""")

    private val DONE_PATTERN = Regex(
        """^(?:all\s+|ok(?:ay)?,?\s+)?done\b|\b(?:all|everything|that's|it's|i'm|i am|we're|we are|task|job|work)\s+done\b|\bdone\s+(?:for you|now|here)\b"""
    )
    private val SET_PATTERN = Regex(
        """(?:^|\b)(?:i|we)\s+(?:have\s+|had\s+|just\s+|already\s+|successfully\s+|also\s+|now\s+)?set\b|\b(?:i've|we've)\s+(?:just\s+|already\s+)?set\b|\b(?:is|are|was|were|has been|have been|had been|got|'s)\s+(?:now\s+|already\s+|all\s+)?set\b|^(?:alarm|timer|reminder|task|event|meeting|calendar|everything|all)\s+(?:is\s+|was\s+|has been\s+|now\s+)?set\b|^(?:all|everything)\s+set\b|^set\s+for\b"""
    )

    private fun pastPatterns(word: String): List<Regex> {
        val forms = if (word == "wrote") listOf("wrote", "written") else if (word == "cancelled") listOf("cancelled", "canceled") else listOf(word)
        val firstForms = forms.joinToString("|")
        val passiveForms = (if (word == "wrote") listOf("written") else forms).joinToString("|")
        val titleForms = forms.joinToString("|")
        return listOf(
            Regex("""(?:\bi\s+(?:have\s+|had\s+|just\s+|already\s+|successfully\s+|also\s+|now\s+)?|\bi've\s+|\bwe've\s+|\bwe\s+(?:have\s+|had\s+|just\s+|already\s+|successfully\s+)?)(?:$firstForms)\b"""),
            Regex("""\b(?:is|are|was|were|has been|have been|had been|got|'s)\s+(?:now\s+|already\s+|successfully\s+)?(?:$passiveForms)\b"""),
            Regex("""^(?:alarm|timer|email|mail|message|text|file|note|task|event|reminder|job|post|comment|issue|payment|refund|page|picture|image|document|result|item|everything|all)\s+(?:is\s+|was\s+|were\s+|are\s+|has been\s+|have been\s+|now\s+)?(?:$titleForms)\b"""),
            Regex("""^(?:$titleForms)\b""")
        )
    }

    private val PAST_PATTERNS: Map<String, List<Regex>> = PAST_WORDS.associateWith { pastPatterns(it) }

    private fun normalize(text: String): String =
        text.replace('\u2019', '\'').replace('\u2018', '\'').lowercase().replace(Regex("\\s+"), " ").trim()

    private fun sentences(text: String): List<String> =
        normalize(text).split(Regex("(?<=[.!?])\\s+|\\n+")).map { it.trim() }.filter { it.isNotEmpty() }

    private fun has(ctx: String, vararg words: String): Boolean = words.any { ctx.contains(it) }

    private fun isOfferOrNegated(sentence: String): Boolean =
        sentence.endsWith("?") || NEGATIVE.containsMatchIn(sentence) || OFFER.containsMatchIn(sentence)

    private fun expectedForSet(ctx: String): List<String> {
        val out = mutableListOf<String>()
        if (has(ctx, "alarm", "alarms", "clock")) out.add("set_clock_alarm")
        if (has(ctx, "timer", "timers", "countdown")) { out.add("set_clock_alarm"); out.add("set_timer") }
        if (has(ctx, "reminder", "reminders", "remind")) { out.add("set_timer"); out.add("schedule_job"); out.add("create_task") }
        if (has(ctx, "event", "meeting", "calendar", "appointment")) { out.add("calendar_create"); out.add("gcal_create"); out.add("calendar_update"); out.add("gcal_update") }
        if (has(ctx, "task", "job")) { out.add("create_task"); out.add("schedule_job") }
        if (has(ctx, "skill")) out.add("save_skill")
        if (out.isNotEmpty()) return out.distinct()
        if (has(ctx, "email", "mail")) return listOf("gmail_send", "mail_send")
        if (has(ctx, "remember", "memory", "fact", "note")) return listOf("remember", "save_result", "lrw_note")
        if (has(ctx, "file", "document", "pdf", "document")) return listOf("make_file", "write_file")
        if (has(ctx, "video", "clip", "animate")) return listOf("make_video")
        if (has(ctx, "picture", "image", "draw")) return listOf("make_image")
        return listOf(ANY)
    }

    private fun expectedForDone(ctx: String): List<String> {
        val set = expectedForSet(ctx)
        if (set != listOf(ANY)) return set
        if (has(ctx, "email", "mail")) return SENT_TOOLS
        if (has(ctx, "sms", "text")) return listOf("send_sms", "share_message")
        if (has(ctx, "shared", "share")) return SHARE_TOOLS
        if (has(ctx, "opened", "open", "page", "url", "website", "browser")) return listOf("open_url", "open_app")
        return listOf(ANY)
    }

    private fun expectedTools(word: String, ctx: String): List<String> {
        if (word == "done") return expectedForDone(ctx)
        if (word == "set") return expectedForSet(ctx)
        if (word == "sent") {
            val out = mutableListOf<String>()
            if (has(ctx, "email", "mail", "gmail")) { out.add("gmail_send"); out.add("mail_send") }
            if (has(ctx, "sms", "text", "phone")) out.add("send_sms")
            if (has(ctx, "message", "messaged")) { out.add("send_message"); out.add("share_message"); out.add("send_sms") }
            if (out.isEmpty()) out.addAll(SENT_TOOLS)
            return out.distinct()
        }
        if (word == "emailed") return listOf("gmail_send", "mail_send")
        if (word == "texted") return listOf("send_sms", "share_message")
        if (word == "messaged") return listOf("send_sms", "send_message", "share_message")
        if (word == "created") {
            val out = mutableListOf<String>()
            if (has(ctx, "image", "picture", "draw")) out.add("make_image")
            if (has(ctx, "file", "document", "pdf", "report")) { out.add("make_file"); out.add("write_file") }
            if (has(ctx, "event", "meeting", "calendar", "appointment")) { out.add("calendar_create"); out.add("gcal_create") }
            if (has(ctx, "task")) out.add("create_task")
            if (has(ctx, "issue")) out.add("github_create_issue")
            if (has(ctx, "folder")) out.add("drive_create_folder")
            if (has(ctx, "link")) out.add("stripe_payment_link")
            if (has(ctx, "skill")) out.add("save_skill")
            if (has(ctx, "demo")) { out.add("lrw_make_demo"); out.add("lrw_open_demo") }
            if (out.isEmpty()) out.addAll(CREATE_TOOLS)
            return out.distinct()
        }
        if (word == "saved") {
            val out = mutableListOf<String>()
            if (has(ctx, "file", "document", "pdf", "report")) { out.add("make_file"); out.add("write_file") }
            if (has(ctx, "image", "picture")) out.add("make_image")
            if (has(ctx, "result", "library")) out.add("save_result")
            if (has(ctx, "memory", "fact", "remember")) out.add("remember")
            if (has(ctx, "draft")) { out.add("gmail_draft"); out.add("mail_draft"); out.add("lrw_save_draft") }
            if (has(ctx, "lead")) out.add("lrw_save_lead")
            if (has(ctx, "note")) { out.add("remember"); out.add("lrw_note"); out.add("write_file") }
            if (has(ctx, "skill")) out.add("save_skill")
            if (has(ctx, "image", "picture")) out.add("make_image")
            if (out.isEmpty()) out.addAll(SAVE_TOOLS)
            return out.distinct()
        }
        if (word == "added") {
            val out = mutableListOf<String>()
            if (has(ctx, "event", "meeting", "calendar", "appointment")) { out.add("calendar_create"); out.add("gcal_create") }
            if (has(ctx, "task")) out.add("create_task")
            if (has(ctx, "memory", "fact", "note")) out.add("remember")
            if (has(ctx, "file", "document")) { out.add("make_file"); out.add("write_file") }
            if (out.isEmpty()) out.addAll(ADD_TOOLS)
            return out.distinct()
        }
        if (word == "deleted" || word == "removed") {
            val out = mutableListOf<String>()
            if (has(ctx, "timer", "reminder")) { out.add("cancel_timer"); out.add("delete_timer"); out.add("delete_task") }
            if (has(ctx, "event", "meeting", "calendar", "appointment")) { out.add("calendar_delete"); out.add("gcal_delete") }
            if (has(ctx, "task", "job")) out.add("delete_task")
            if (has(ctx, "issue", "github")) out.add("github_close_issue")
            if (out.isEmpty()) out.addAll(DELETE_TOOLS)
            return out.distinct()
        }
        if (word == "posted") {
            if (has(ctx, "comment", "issue", "github", "pr", "pull")) return listOf("github_comment")
            return listOf("github_comment", "mcp_call", "send_message")
        }
        if (word == "published") return listOf("mcp_call", "cloud_run")
        if (word == "opened") {
            val out = mutableListOf<String>()
            if (has(ctx, "app")) out.add("open_app")
            if (has(ctx, "page", "url", "website", "site", "link", "browser", "example.")) out.add("open_url")
            if (has(ctx, "demo")) out.add("lrw_open_demo")
            if (out.isEmpty()) { out.add("open_url"); out.add("open_app"); out.add("lrw_open_demo") }
            if (has(ctx, "page", "url", "website", "site", "link", "browser")) out.remove("open_app")
            if (has(ctx, "app")) out.remove("open_url")
            return out.distinct().ifEmpty { listOf("open_url", "open_app") }
        }
        if (word == "wrote") {
            val out = mutableListOf<String>()
            if (has(ctx, "email", "mail")) { out.add("gmail_draft"); out.add("mail_draft") }
            if (has(ctx, "issue", "github")) out.add("github_create_issue")
            if (has(ctx, "comment")) out.add("github_comment")
            if (has(ctx, "file", "note", "document", "story", "letter", "text")) { out.add("write_file"); out.add("make_file") }
            if (out.isEmpty()) out.addAll(listOf("write_file", "make_file", "github_create_issue", "github_comment"))
            return out.distinct()
        }
        if (word == "shared") {
            val out = mutableListOf<String>()
            if (has(ctx, "file")) out.add("share_file")
            if (has(ctx, "message", "text")) out.add("share_message")
            if (has(ctx, "link", "drive")) out.add("drive_share_link")
            return out.distinct().ifEmpty { SHARE_TOOLS }
        }
        if (word == "uploaded") return if (has(ctx, "drive")) listOf("drive_upload") else listOf("drive_upload", "upload_file")
        if (word == "downloaded") return listOf("drive_download")
        if (word == "scheduled") {
            val out = mutableListOf<String>()
            if (has(ctx, "alarm", "clock")) out.add("set_clock_alarm")
            if (has(ctx, "timer", "reminder")) out.add("set_timer")
            if (has(ctx, "event", "meeting", "calendar", "appointment")) { out.add("calendar_create"); out.add("gcal_create"); out.add("calendar_update"); out.add("gcal_update") }
            if (has(ctx, "job")) out.add("schedule_job")
            return out.distinct().ifEmpty { SCHEDULE_TOOLS }
        }
        if (word == "cancelled" || word == "canceled") return expectedTools("deleted", ctx)
        if (word == "closed") {
            if (has(ctx, "issue", "github", "pr", "pull")) return listOf("github_close_issue")
            if (has(ctx, "task", "job")) return listOf("delete_task")
            return listOf("github_close_issue", "delete_task", "cancel_timer")
        }
        if (word == "commented") return listOf("github_comment")
        if (word == "updated") return listOf("calendar_update", "gcal_update")
        if (word == "refunded") return listOf("stripe_refund")
        return emptyList()
    }

    private fun claim(word: String, sentence: String, request: String): ActionClaim =
        ActionClaim(word, expectedTools(word, "$sentence $request"))

    /**
     * Finds all action claims in a final reply. request is the user message for this turn; it helps
     * map a short reply such as "Done." to the matching real tool (for example set_clock_alarm).
     */
    fun claims(text: String, request: String = ""): List<ActionClaim> {
        val out = mutableListOf<ActionClaim>()
        val req = normalize(request)
        for (sentence in sentences(text)) {
            if (isOfferOrNegated(sentence)) continue
            if (DONE_PATTERN.containsMatchIn(sentence)) out.add(claim("done", sentence, req))
            if (SET_PATTERN.containsMatchIn(sentence)) out.add(claim("set", sentence, req))
            for (word in PAST_WORDS) {
                if (PAST_PATTERNS[word]!!.any { it.containsMatchIn(sentence) }) out.add(claim(word, sentence, req))
            }
            if (SUCCESS_WORD.containsMatchIn(sentence)) {
                for (tool in ALL_TOOLS) {
                    if (Regex("""\b${Regex.escape(tool)}\b""").containsMatchIn(sentence)) {
                        out.add(ActionClaim(tool, listOf(tool)))
                    }
                }
            }
        }
        return out.distinctBy { it.word + "|" + it.expectedTools.joinToString(",") }
    }

    /** Returns the first claim that no successful tool result in this turn backs, or null. */
    fun firstUnbacked(claims: List<ActionClaim>, okTools: Collection<String>): ActionClaim? {
        for (c in claims) {
            if (c.expectedTools.isEmpty()) continue
            val backed = if (c.expectedTools.contains(ANY)) okTools.isNotEmpty() else okTools.any { it in c.expectedTools }
            if (!backed) return c
        }
        return null
    }

    /** One short system nudge. Lists the real tool (or tools) that can back the claim. */
    fun nudge(claim: ActionClaim): String {
        val tools = if (claim.expectedTools.contains(ANY) || claim.expectedTools.isEmpty()) {
            "the matching tool (for example set_clock_alarm, set_timer, create_task, make_file, remember, gmail_send)"
        } else {
            claim.expectedTools.take(6).joinToString(", ")
        }
        return "ACTION CHECK: Your last reply claimed an action happened, but no matching tool ran. " +
            "Call the tool now: $tools. Reply with one JSON tool call only, or say plainly that you did not do it."
    }

    fun isActionWord(word: String): Boolean = word in ACTION_WORDS
}
