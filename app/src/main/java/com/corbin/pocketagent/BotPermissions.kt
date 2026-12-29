package com.corbin.pocketagent

/**
 * Piece 46: per-bot Apps, Vault entries and tool permissions.
 * The same keys, words and block lines as desktop/src/lib/bot-permissions.js.
 * Empty deny lists mean everything is allowed, so older bots keep every power they had.
 */
object BotPermissions {
    const val TITLE = "Permissions"
    const val DEFAULT_LINE = "Everything is allowed for this bot. Turn off anything it should not use."
    const val OFF_LINE = "Only the ticked apps, Vault entries and tools are allowed for this bot."
    const val HELP = "Chats, group chats, helpers, schedules, triggers and workflows all follow these switches."
    const val APPS_TITLE = "Apps"
    const val VAULT_TITLE = "Vault"
    const val TOOLS_TITLE = "Tools"
    const val APPS_HELP = "Connected apps and MCP tools this bot may use. Off means every tool for that app is blocked."
    const val VAULT_HELP = "Saved logins this bot may read. Passwords stay hidden; the bot sees the site, username, URL and note."
    const val TOOLS_HELP = "Each tool this bot may call. Off means the call is blocked and listed in the run log."
    const val VAULT_NONE = "No saved Vault entries yet."
    const val ABLITERATED_APPS = "Apps: off"
    const val ABLITERATED_VAULT = "Vault: off"
    const val ABLITERATED_TOOLS = "Tools: off"
    const val LOG_RULE = "Permissions"
    const val LOG_OUTCOME = "blocked"
    const val VAULT_TOOL = "vault_get"
    const val VAULT_USE_TOOL = "vault_use"

    data class AppOption(val key: String, val label: String, val help: String)

    val APPS = listOf(
        AppOption("gmail", "Gmail", "Search, read, draft and send Gmail."),
        AppOption("calendar", "Calendar", "Phone and Google calendar events."),
        AppOption("drive", "Drive", "Google Drive files and folders."),
        AppOption("contacts", "Contacts", "Search phone contacts."),
        AppOption("github", "GitHub", "Repositories, issues and pull requests."),
        AppOption("mcp", "MCP tools", "Remote MCP tools and calls."),
        AppOption("workshop", "Local Reach Workshop", "Web search, Stripe payments and AgentMail.")
    )

    /** Every tool the phone agent can call. Same names as Tools.kt. */
    val TOOL_NAMES = listOf(
        "open_url", "read_page", "click", "type_into", "select_option", "toggle_checkbox", "screenshot", "upload_file", "scroll", "wait_for", "go_back", "describe_screen",
        "spawn_agent", "send_message", "read_inbox", "delegate_to_bot", "join_delegations", "peer_bot", "remember", "recall",
        "make_file", "make_image", "make_video", "write_file", "list_files", "share_file", "attach_files", "notify", "ask",
        "set_clock_alarm", "set_timer", "list_timers", "cancel_timer", "schedule_job", "read_screen", "tap_text", "tap_xy",
        "swipe", "back", "home", "recents", "open_app", "read_sheet", "summarize_sheet", "read_image", "extract_text",
        "gmail_search", "gmail_read", "gmail_send", "gmail_draft", "calendar_list", "calendar_create", "calendar_update",
        "calendar_delete", "gcal_list", "gcal_create", "gcal_update", "gcal_delete", "drive_list", "drive_search",
        "drive_read", "drive_download", "drive_upload", "drive_create_folder", "drive_share_link", "search_contacts",
        "send_sms", "open_sms_draft", "share_message", "create_task", "list_tasks", "pause_task", "resume_task",
        "run_task_now", "delete_task", "task_history", "use_skill", "save_skill", "list_skills", "github_list_repos",
        "github_read_file", "github_list_issues", "github_read_issue", "github_read_pull", "github_create_issue",
        "github_comment", "github_close_issue", "mcp_list_tools", "mcp_call", "request_payment", "cloud_run",
        "web_search", "stripe_payment_link", "stripe_list_payments", "stripe_get_payment", "stripe_refund",
        "mail_inbox", "mail_read", "mail_draft", "mail_send", "lrw_workspace_read", "lrw_save_lead", "lrw_make_demo",
        "lrw_open_demo", "lrw_save_draft", "lrw_note", VAULT_TOOL, VAULT_USE_TOOL, "booking_fill", "payment_use"
    )

    fun appLabel(key: String): String = APPS.firstOrNull { it.key == key }?.label ?: key

    /** The connected app a tool belongs to, or null when the tool stands alone. */
    fun appForTool(tool: String): String? {
        val t = tool.trim()
        if (t == VAULT_TOOL || t == VAULT_USE_TOOL || t == "booking_fill" || t == "payment_use") return null
        return when {
            t.startsWith("gmail_") -> "gmail"
            t.startsWith("calendar_") || t.startsWith("gcal_") -> "calendar"
            t.startsWith("drive_") -> "drive"
            t == "search_contacts" -> "contacts"
            t.startsWith("github_") || t == "cloud_run" -> "github"
            t == "mcp_list_tools" || t == "mcp_call" -> "mcp"
            t == "web_search" || t.startsWith("stripe_") || t.startsWith("mail_") || t.startsWith("lrw_") -> "workshop"
            else -> null
        }
    }

    fun parseDeny(raw: String?): Set<String> =
        raw.orEmpty().split(',').map { it.trim() }.filter { it.isNotEmpty() }.toSet()

    fun encodeDeny(values: Collection<String>): String =
        values.map { it.trim() }.filter { it.isNotEmpty() }.distinct().sorted().joinToString(",")

    fun appAllowed(bot: Bot, key: String): Boolean = key !in parseDeny(bot.denyApps)
    fun toolAllowed(bot: Bot, tool: String): Boolean = tool !in parseDeny(bot.denyTools)
    fun vaultAllowed(bot: Bot, id: Long): Boolean = id.toString() !in parseDeny(bot.denyVault)

    fun hasAnyOff(bot: Bot): Boolean =
        parseDeny(bot.denyApps).isNotEmpty() || parseDeny(bot.denyVault).isNotEmpty() || parseDeny(bot.denyTools).isNotEmpty()

    fun summaryLine(bot: Bot): String = if (hasAnyOff(bot)) OFF_LINE else DEFAULT_LINE

    fun blockedToolLine(bot: Bot, tool: String): String =
        "Blocked for ${bot.name}: tool $tool is off for this bot."

    fun blockedAppLine(bot: Bot, appKey: String, tool: String): String =
        "Blocked for ${bot.name}: app ${appLabel(appKey)} is off for this bot ($tool)."

    fun blockedVaultLine(bot: Bot, site: String): String =
        "Blocked for ${bot.name}: Vault item \"${site.trim()}\" is off for this bot."

    /** The block line for a tool call, or null when the call is allowed. */
    fun blockedLine(bot: Bot?, tool: String): String? {
        if (bot == null) return null
        val name = tool.trim()
        if (!toolAllowed(bot, name)) return blockedToolLine(bot, name)
        val app = appForTool(name)
        if (app != null && !appAllowed(bot, app)) return blockedAppLine(bot, app, name)
        return null
    }

    /** Same words as the desktop formatter. Password never leaves the Vault. */
    fun vaultText(entries: List<VaultLogin>): String =
        entries.joinToString("\n\n") { e ->
            "Saved login: ${e.site}\nUsername: ${e.username.ifBlank { "(none)" }}\nURL: ${e.url.ifBlank { "(none)" }}\nNote: ${e.note.ifBlank { "(none)" }}"
        } + "\n\nPassword stays hidden. Open Vault to copy it."
}
