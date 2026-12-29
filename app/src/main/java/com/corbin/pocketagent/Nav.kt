package com.corbin.pocketagent

// Piece 44: plain option areas and per-bot settings rows.
// Pure data so the phone UI and the JVM tests share one map.

data class OptionArea(val key: String, val title: String, val subtitle: String)
data class OptionRow(val key: String, val title: String, val subtitle: String, val target: String)

object OptionsMap {
    const val AREA_BOTS = "bots"
    const val AREA_CHAT = "chat"
    const val AREA_AI = "ai"
    const val AREA_COMPUTER = "computer"
    const val AREA_APPS = "apps"
    const val AREA_AUTOMATIONS = "automations"
    const val AREA_APPROVALS = "approvals"
    const val AREA_SETTINGS = "settings"

    const val TARGET_BOTS = "bots"
    const val TARGET_NEW_BOT = "new_bot"
    const val TARGET_MEMORY = "memory"
    const val TARGET_CHAT = "chat"
    const val TARGET_GROUP_CHATS = "group_chats"
    const val TARGET_TEAMS = "teams"
    const val TARGET_MODELS = "models"
    const val TARGET_ADD_PROVIDER = "add_provider"
    const val TARGET_SETTINGS_AI = "settings_ai"
    const val TARGET_VAULT = "vault"
    const val TARGET_BOOKINGS = "bookings"
    const val TARGET_PAYMENTS = "payments"
    const val TARGET_MY_DETAILS = "my_details"
    const val TARGET_PAYMENT_CARD = "payment_card"
    const val TARGET_MY_EMAIL = "my_email"
    const val TARGET_LIBRARY = "library"
    const val TARGET_FILES = "files"
    const val TARGET_WORKSHOP = "workshop"
    const val TARGET_DASHBOARD = "dashboard"
    const val TARGET_WEEK = "week"
    const val TARGET_REPORT = "report"
    const val TARGET_LAPTOP = "laptop"
    const val TARGET_CONNECTORS = "connectors"
    const val TARGET_CLOUD = "cloud"
    const val TARGET_TOOLS = "tools"
    const val TARGET_ROUTINES = "routines"
    const val TARGET_SCHEDULED = "scheduled"
    const val TARGET_TRIGGERS = "triggers"
    const val TARGET_ALARMS = "alarms"
    const val TARGET_WORKFLOWS = "workflows"
    const val TARGET_CHECKIN = "checkin"
    const val TARGET_TASKS = "tasks"
    const val TARGET_RULES = "rules"
    const val TARGET_APPROVAL_INBOX = "approval_inbox"
    const val TARGET_FOLLOWUPS = "followups"
    const val TARGET_BOT_FOLLOWUPS = "bot_followups"
    const val TARGET_SETTINGS_APP = "settings_app"
    const val TARGET_SYNC = "sync"
    const val TARGET_MACHINES = "machines"
    const val TARGET_SHARED_PAGES = "shared_pages"
    const val TARGET_SKILLS = "skills"
    const val TARGET_BOT_CHAT = "bot_chat"
    const val TARGET_BOT_LIBRARY = "bot_library"
    const val TARGET_BOT_PERMISSIONS = "bot_permissions"
    const val TARGET_BOT_PAGES = "bot_pages"
    const val TARGET_BOT_SETTINGS = "bot_settings"
    const val TARGET_BOT_NOTIFY = "bot_notify"

    val AREAS = listOf(
        OptionArea(AREA_BOTS, "Bots", "Every contact is a bot. Pick one, make a new one, or open a group chat."),
        OptionArea(AREA_CHAT, "Chat", "Talk with your active bot."),
        OptionArea(AREA_AI, "AI", "Models, test models, last calls and your own provider."),
        OptionArea(AREA_COMPUTER, "Computer", "Browser card, Vault, own email inbox, Library and files."),
        OptionArea(AREA_APPS, "Apps", "Connected apps and MCP server URL."),
        OptionArea(AREA_AUTOMATIONS, "Automations", "Schedules, triggers, workflows and group lead check-in."),
        OptionArea(AREA_APPROVALS, "Approvals", "Approval cards, Auto Review rules and run log."),
        OptionArea(AREA_SETTINGS, "Settings", "Look, abliterated, updates, sync, data and wipe."),
    )

    private val ROWS: Map<String, List<OptionRow>> = mapOf(
        AREA_BOTS to listOf(
            OptionRow("bots", "Bots", "Contacts, New bot and one settings page per bot.", TARGET_BOTS),
            OptionRow("new-bot", "New bot", "Name a bot and give it a one-line job.", TARGET_NEW_BOT),
            OptionRow("memory", "What I remember", "Facts kept for Rook.", TARGET_MEMORY),
            OptionRow("groups", "Group chats", "2 to 6 bots in one thread, with a lead check-in.", TARGET_GROUP_CHATS),
            OptionRow("teams", "Teams", "Saved teams with a lead, run rules, one-goal runs and history.", TARGET_TEAMS),
        ),
        AREA_CHAT to listOf(
            OptionRow("open-chat", "Open chat", "Talk with your active bot.", TARGET_CHAT),
            OptionRow("groups", "Group chats", "Group chats live with the bots.", TARGET_GROUP_CHATS),
            OptionRow("teams", "Teams", "Saved teams run from Bots > Teams.", TARGET_TEAMS),
        ),
        AREA_AI to listOf(
            OptionRow("models", "Models", "The model chain and provider status.", TARGET_MODELS),
            OptionRow("test-models", "Test models", "Run one real short test for each model.", TARGET_MODELS),
            OptionRow("last-calls", "Last calls", "The last 20 model calls and their result.", TARGET_MODELS),
            OptionRow("add-provider", "Add your own provider", "Any OpenAI-compatible chat server.", TARGET_ADD_PROVIDER),
            OptionRow("builtin-custom", "Built-in models and custom endpoint", "Built-in key status and the optional custom endpoint.", TARGET_SETTINGS_AI),
        ),
        AREA_COMPUTER to listOf(
            OptionRow("browser-card", "Browser card control", "The web page card inside chat, including take over and done.", TARGET_CHAT),
            OptionRow("vault", "Vault", "Saved logins, locked until you unlock them.", TARGET_VAULT),
            OptionRow("bookings", "Bookings", "What Rook booked with your approval, with Cancel this booking.", TARGET_BOOKINGS),
            OptionRow("payments", "Payments", "Payments you approved and the last 4 of the card used.", TARGET_PAYMENTS),
            OptionRow("my-email", "My email", "Rook's own email address and inbox.", TARGET_MY_EMAIL),
            OptionRow("library", "Library", "Files, images, pages and results by bot.", TARGET_LIBRARY),
            OptionRow("files", "Files", "Files in Rook's folder; view, share or delete.", TARGET_FILES),
            OptionRow("workshop", "Local Reach Workshop", "The local workspace and its daily run.", TARGET_WORKSHOP),
            OptionRow("dashboard", "Dashboard", "The Local Reach Workshop overview.", TARGET_DASHBOARD),
            OptionRow("week", "This week", "The Local Reach Workshop weekly money review.", TARGET_WEEK),
            OptionRow("report", "Client report", "The Local Reach Workshop monthly client report.", TARGET_REPORT),
            OptionRow("laptop", "Laptop control", "Send simple orders to Rook on your Windows laptop.", TARGET_LAPTOP),
        ),
        AREA_APPS to listOf(
            OptionRow("connected-apps", "Connected apps", "GitHub, Google and other connected apps.", TARGET_CONNECTORS),
            OptionRow("mcp", "MCP server URL", "Add one remote MCP server and its headers.", TARGET_CONNECTORS),
            OptionRow("cloud", "Cloud computer", "Free GitHub Actions computer for heavy work.", TARGET_CLOUD),
            OptionRow("tools", "All phone tools", "Mail, Calendar, Contacts, Media, Search and more.", TARGET_TOOLS),
        ),
        AREA_AUTOMATIONS to listOf(
            OptionRow("alarms", "Alarms", "Alarms, reminders, timers and bot wake-ups that ring. Replaces old schedules and timers.", TARGET_ALARMS),
            OptionRow("routines", "Schedules and routines", "Clock and event routines: pause, resume, run now.", TARGET_ROUTINES),
            OptionRow("scheduled", "Scheduled jobs", "One-time and repeated jobs Rook runs for you.", TARGET_SCHEDULED),
            OptionRow("triggers", "Triggers", "Start work when something happens.", TARGET_TRIGGERS),
            OptionRow("workflows", "Workflows", "Multi-step work with a mesh view.", TARGET_WORKFLOWS),
            OptionRow("checkin", "Group lead check-in", "The lead bot asks the group for status on a schedule.", TARGET_CHECKIN),
            OptionRow("tasks", "Tasks", "Background tasks Rook can run now, pause or resume.", TARGET_TASKS),
        ),
        AREA_APPROVALS to listOf(
            OptionRow("follow-ups", "Follow-ups", "Open items left half done across all bots. Do it, Not now or Drop.", TARGET_FOLLOWUPS),
            OptionRow("approval-inbox", "Approval Inbox", "Everything waiting on you from every bot, plus kept history.", TARGET_APPROVAL_INBOX),
            OptionRow("approval-cards", "Approval cards", "When a bot stops to ask, answer the card in chat.", TARGET_CHAT),
            OptionRow("auto-review", "Auto Review rules", "Simple exact-match rules that decide before a card.", TARGET_RULES),
            OptionRow("run-log", "Run log", "The last automatic decisions.", TARGET_RULES),
        ),
    )

    val SETTINGS_ROWS = listOf(
        OptionRow("look", "Look and Abliterated", "Normal black-blue or Abliterated dark red. Use the buttons on the chat screen.", TARGET_CHAT),
        OptionRow("updates", "Updates and What's new", "Update card and What's new card appear at the top of chat.", TARGET_CHAT),
        OptionRow("sync", "Sync", "Last sync time and Sync now.", TARGET_SYNC),
        OptionRow("machines", "Machines", "This phone, your laptop and other paired copies. Pick which one runs a job.", TARGET_MACHINES),
        OptionRow("my-details", "My details", "Saved name, email, phone, date, time and party size for booking forms.", TARGET_MY_DETAILS),
        OptionRow("payment-card", "Payment card", "Saved card, encrypted like the Vault. Only the last 4 are shown.", TARGET_PAYMENT_CARD),
        OptionRow("data-wipe", "Data and wipe", "Delete Rook's files. Abliterated chat wipes when you leave it or close the app.", TARGET_FILES),
        OptionRow("settings-app", "App lock and screen control", "App lock, screen control, built-in models and custom endpoint.", TARGET_SETTINGS_APP),
    )

    fun area(key: String): OptionArea? = AREAS.firstOrNull { it.key == key }

    fun rows(areaKey: String): List<OptionRow> = ROWS[areaKey].orEmpty()

    fun botRows(botName: String, isLead: Boolean): List<OptionRow> = listOf(
        OptionRow("instructions", "Instructions", "Name, one-line job, colour and lead switch for $botName.", TARGET_BOT_SETTINGS),
        OptionRow("model", "Model", "This bot uses the AI models.", TARGET_MODELS),
        OptionRow("memory", "Memory", "Facts $botName remembers.", TARGET_MEMORY),
        OptionRow("skills", "Skills", "Ways of working $botName can repeat.", TARGET_SKILLS),
        OptionRow("working-folder", "Working folder and Library", "Files, images, pages and results for $botName.", TARGET_BOT_LIBRARY),
        OptionRow("permissions", "Permissions", "Apps, Vault entries and tools $botName may use.", TARGET_BOT_PERMISSIONS),
        OptionRow("followups", "Follow-ups", "Things $botName left half done, from real events only.", TARGET_BOT_FOLLOWUPS),
        OptionRow("apps", "Apps it can use", "Connected apps and MCP server.", TARGET_CONNECTORS),
        OptionRow("vault", "Vault access", "Saved logins this bot can use.", TARGET_VAULT),
        OptionRow("notify", "Notify me", if (isLead) "Notifications for $botName. The lead bot is marked here too." else "Notifications for $botName.", TARGET_BOT_NOTIFY),
        OptionRow("chat", "Chat with this bot", "Open $botName's own chat.", TARGET_BOT_CHAT),
        OptionRow("pages", "Pages", "Published pages for $botName.", TARGET_BOT_PAGES),
    )

    /** Which area a screen belongs to. Used by tests and to keep the map honest. */
    fun areaOfTarget(target: String): String? {
        for ((areaKey, list) in ROWS) if (list.any { it.target == target }) return areaKey
        if (SETTINGS_ROWS.any { it.target == target }) return AREA_SETTINGS
        return when (target) {
            TARGET_BOT_CHAT, TARGET_BOT_LIBRARY, TARGET_BOT_PAGES, TARGET_BOT_SETTINGS, TARGET_BOT_NOTIFY, TARGET_BOT_PERMISSIONS, TARGET_BOT_FOLLOWUPS, TARGET_SKILLS -> AREA_BOTS
            else -> null
        }
    }
}
