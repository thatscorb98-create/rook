package com.corbin.pocketagent

import android.content.ContentValues
import android.content.Context
import android.database.Cursor
import android.database.sqlite.SQLiteDatabase
import android.database.sqlite.SQLiteOpenHelper
import org.json.JSONArray
import org.json.JSONObject

/** SQLite storage in the app's own folder. No account, no sign-in, no cloud. */
class MemoryDb(context: Context) : SQLiteOpenHelper(context.applicationContext, NAME, null, VERSION), MemoryBackend, JobStore, AutomationStore, RoutineStore, ApprovalStore, TimerStore, AutoRuleStore, ProviderBackend, RunQueueStore, VideoRunStore, FollowUpStore, AlwaysAllowStore {
    private val appContext = context.applicationContext

    override fun onCreate(db: SQLiteDatabase) {
        db.execSQL("CREATE TABLE facts (id INTEGER PRIMARY KEY AUTOINCREMENT, text TEXT NOT NULL, learned_at INTEGER NOT NULL, source TEXT NOT NULL, bot_id INTEGER NOT NULL DEFAULT 1, channel_id INTEGER NOT NULL DEFAULT 1)")
        db.execSQL("CREATE TABLE tasks (id INTEGER PRIMARY KEY AUTOINCREMENT, text TEXT NOT NULL, status TEXT NOT NULL, done TEXT NOT NULL DEFAULT '', updated_at INTEGER NOT NULL, bot_id INTEGER NOT NULL DEFAULT 1, channel_id INTEGER NOT NULL DEFAULT 1)")
        createChannelsTable(db)
        db.execSQL("CREATE TABLE messages (id INTEGER PRIMARY KEY AUTOINCREMENT, role TEXT NOT NULL, content TEXT NOT NULL, created_at INTEGER NOT NULL)")
        db.execSQL("CREATE TABLE notes (id INTEGER PRIMARY KEY AUTOINCREMENT, text TEXT NOT NULL, created_at INTEGER NOT NULL)")
        createJobs(db)
        createAutomations(db)
        createBotTables(db)
        createLibraryTable(db)
        createRoutineTables(db)
        createTaughtRoutinesTable(db)
        createApprovalsTable(db)
        createTimers(db)
        createVaultTable(db)
        createAutoReviewTables(db)
        createProviderTable(db)
        createLrwEventsTable(db)
        createRunQueueTable(db)
        createBookingsTables(db)
        createTeamsTables(db)
        createFollowUpTables(db)
        createConnectorAccountsTable(db)
        createDraftCardsTable(db)
        createMachinesTable(db)
        createHandoffsTable(db)
    }

    /** Piece 85: channels plus scoped rows. Old rows move to Main (id 1) with their ids kept. */
    private fun createChannelsTable(db: SQLiteDatabase) {
        db.execSQL("CREATE TABLE IF NOT EXISTS channels (id INTEGER PRIMARY KEY AUTOINCREMENT, name TEXT NOT NULL UNIQUE, instructions TEXT NOT NULL DEFAULT '', created_at INTEGER NOT NULL, updated_at INTEGER NOT NULL, last_used_at INTEGER NOT NULL DEFAULT 0)")
        val now = System.currentTimeMillis()
        db.execSQL("INSERT OR IGNORE INTO channels (id, name, instructions, created_at, updated_at, last_used_at) VALUES (1, 'Main', '', ?, ?, 0)", arrayOf<Any>(now, now))
    }

    private fun addChannelColumn(db: SQLiteDatabase, table: String) {
        try { db.execSQL("ALTER TABLE $table ADD COLUMN channel_id INTEGER NOT NULL DEFAULT 1") } catch (e: Exception) { }
    }

    override fun onUpgrade(db: SQLiteDatabase, oldVersion: Int, newVersion: Int) {
        if (oldVersion < 2) createJobs(db)
        if (oldVersion < 3) createAutomations(db)
        if (oldVersion < 5) createRoutineTables(db)
        if (oldVersion < 6) createApprovalsTable(db)
        if (oldVersion < 7) createTimers(db)
        if (oldVersion < 8) createLibraryTable(db)
        if (oldVersion < 9) createVaultTable(db)
        if (oldVersion < 10) {
            createAutoReviewTables(db)
            if (oldVersion >= 4) db.execSQL("ALTER TABLE bots ADD COLUMN notify INTEGER NOT NULL DEFAULT 1")
        }
        if (oldVersion < 4) {
            db.execSQL("ALTER TABLE facts ADD COLUMN bot_id INTEGER NOT NULL DEFAULT 1")
            db.execSQL("ALTER TABLE tasks ADD COLUMN bot_id INTEGER NOT NULL DEFAULT 1")
            createBotTables(db)
            // Old chat moves to Rook's (bot 1) history.
            db.execSQL("INSERT INTO bot_messages (bot_id, role, content, created_at) SELECT 1, role, content, created_at FROM messages")
        }
        if (oldVersion in 4 until 11) {
            db.execSQL("ALTER TABLE bots ADD COLUMN lead INTEGER NOT NULL DEFAULT 0")
            db.execSQL("ALTER TABLE group_threads ADD COLUMN everyone_replies INTEGER NOT NULL DEFAULT 0")
        }
        if (oldVersion < 11) {
            db.execSQL("UPDATE bots SET lead = 1 WHERE id = 1 AND NOT EXISTS (SELECT 1 FROM bots WHERE lead = 1)")
        }
        if (oldVersion < 12) createProviderTable(db)
        if (oldVersion in 4 until 13) {
            db.execSQL("ALTER TABLE group_threads ADD COLUMN updated_at INTEGER NOT NULL DEFAULT 0")
            db.execSQL("UPDATE group_threads SET updated_at = created_at WHERE updated_at = 0")
        }
        // Piece 45: per-bot model override. Blank means the shared chain.
        if (oldVersion in 4 until 14) {
            db.execSQL("ALTER TABLE bots ADD COLUMN model TEXT NOT NULL DEFAULT ''")
        }
        // Piece 46: per-bot permissions. Empty lists mean everything is allowed.
        if (oldVersion in 4 until 15) {
            db.execSQL("ALTER TABLE bots ADD COLUMN deny_apps TEXT NOT NULL DEFAULT ''")
            db.execSQL("ALTER TABLE bots ADD COLUMN deny_vault TEXT NOT NULL DEFAULT ''")
            db.execSQL("ALTER TABLE bots ADD COLUMN deny_tools TEXT NOT NULL DEFAULT ''")
        }
        // Piece 48: bot instructions and pause switch.
        if (oldVersion in 4 until 17) {
            db.execSQL("ALTER TABLE bots ADD COLUMN instructions TEXT NOT NULL DEFAULT ''")
            db.execSQL("ALTER TABLE bots ADD COLUMN paused INTEGER NOT NULL DEFAULT 0")
        }
        // Piece 49: per-bot Auto Review mode and decision source labels.
        if (oldVersion in 4 until 18) {
            db.execSQL("ALTER TABLE bots ADD COLUMN auto_review TEXT NOT NULL DEFAULT 'off'")
        }
        if (oldVersion in 10 until 18) {
            db.execSQL("ALTER TABLE auto_review_log ADD COLUMN source TEXT NOT NULL DEFAULT 'Auto Review (global)'")
        }
        if (oldVersion in 6 until 18) {
            db.execSQL("ALTER TABLE approval_history ADD COLUMN source TEXT NOT NULL DEFAULT ''")
        }
        // Piece 50: Local Reach Workshop event log.
        if (oldVersion < 19) createLrwEventsTable(db)
        // Piece 62: durable background run queue with per-run state.
        if (oldVersion < 21) createRunQueueTable(db)
        // Piece 65: attachment metadata on Library items: source, bytes, mime, chat and turn.
        if (oldVersion in 1 until 22) {
            db.execSQL("ALTER TABLE library_items ADD COLUMN source TEXT NOT NULL DEFAULT ''")
            db.execSQL("ALTER TABLE library_items ADD COLUMN bytes INTEGER NOT NULL DEFAULT 0")
            db.execSQL("ALTER TABLE library_items ADD COLUMN mime TEXT NOT NULL DEFAULT ''")
            db.execSQL("ALTER TABLE library_items ADD COLUMN chat_title TEXT NOT NULL DEFAULT ''")
            db.execSQL("ALTER TABLE library_items ADD COLUMN turn_text TEXT NOT NULL DEFAULT ''")
        }
        // Piece 66: web action log per run.
        if (oldVersion < 23) {
            try { db.execSQL("ALTER TABLE run_queue ADD COLUMN action_log TEXT NOT NULL DEFAULT ''") } catch (e: Exception) { }
        }
        // Piece 68: bookings and payments tables (My details and the payment card live encrypted/plain in vault_meta).
        if (oldVersion < 25) createBookingsTables(db)
        // Piece 69: video jobs reuse run_queue with kind and video metadata JSON (durable poll).
        if (oldVersion < 26) {
            try { db.execSQL("ALTER TABLE run_queue ADD COLUMN kind TEXT NOT NULL DEFAULT 'run'") } catch (e: Exception) { }
            try { db.execSQL("ALTER TABLE run_queue ADD COLUMN video_json TEXT NOT NULL DEFAULT ''") } catch (e: Exception) { }
        }
        // Piece 72: saved teams, team runs and team chat messages.
        if (oldVersion < 27) createTeamsTables(db)
        // Piece 74: named chat sessions, bot sidebar sections, pin/hide/order and unread counts.
        if (oldVersion < 28) {
            try { db.execSQL("ALTER TABLE bots ADD COLUMN section TEXT NOT NULL DEFAULT 'Bots'") } catch (e: Exception) { }
            try { db.execSQL("ALTER TABLE bots ADD COLUMN pinned INTEGER NOT NULL DEFAULT 0") } catch (e: Exception) { }
            try { db.execSQL("ALTER TABLE bots ADD COLUMN hidden INTEGER NOT NULL DEFAULT 0") } catch (e: Exception) { }
            try { db.execSQL("ALTER TABLE bots ADD COLUMN bot_order INTEGER NOT NULL DEFAULT 0") } catch (e: Exception) { }
            try { db.execSQL("ALTER TABLE bot_messages ADD COLUMN session_id INTEGER NOT NULL DEFAULT 0") } catch (e: Exception) { }
            db.execSQL("CREATE TABLE IF NOT EXISTS chat_sessions (id INTEGER PRIMARY KEY AUTOINCREMENT, bot_id INTEGER NOT NULL DEFAULT 1, title TEXT NOT NULL DEFAULT 'New chat', pinned INTEGER NOT NULL DEFAULT 0, hidden INTEGER NOT NULL DEFAULT 0, unread INTEGER NOT NULL DEFAULT 0, created_at INTEGER NOT NULL, updated_at INTEGER NOT NULL)")
            try {
                db.execSQL("INSERT INTO chat_sessions (bot_id, title, created_at, updated_at) SELECT bot_id, 'New chat', MIN(created_at), MAX(created_at) FROM bot_messages WHERE session_id = 0 GROUP BY bot_id")
                db.execSQL("UPDATE bot_messages SET session_id = COALESCE((SELECT s.id FROM chat_sessions s WHERE s.bot_id = bot_messages.bot_id ORDER BY s.id LIMIT 1), 0) WHERE session_id = 0")
            } catch (e: Exception) { }
        }
        // Piece 76: proactive follow-ups and their quiet-hours/daily-limit settings.
        if (oldVersion < 29) createFollowUpTables(db)
        // Piece 67: Vault per bot, key/token entries, last used and encrypted vault_meta.
        if (oldVersion >= 9 && oldVersion < 24) {
            db.execSQL("ALTER TABLE vault_items ADD COLUMN bot_id INTEGER NOT NULL DEFAULT 1")
            db.execSQL("ALTER TABLE vault_items ADD COLUMN kind TEXT NOT NULL DEFAULT 'login'")
            db.execSQL("ALTER TABLE vault_items ADD COLUMN name TEXT NOT NULL DEFAULT ''")
            db.execSQL("ALTER TABLE vault_items ADD COLUMN last_used_at INTEGER NOT NULL DEFAULT 0")
            db.execSQL("UPDATE vault_items SET name = site WHERE name = ''")
        }
        if (oldVersion < 24) {
            db.execSQL("CREATE TABLE IF NOT EXISTS vault_meta (key TEXT PRIMARY KEY, value TEXT NOT NULL)")
        }
        // Piece 51: per-bot auto-send for LRW follow-ups. Off by default.
        if (oldVersion in 4 until 20) {
            db.execSQL("ALTER TABLE bots ADD COLUMN follow_up_auto_send INTEGER NOT NULL DEFAULT 0")
        }
        // Piece 77: per-bot peer visibility. On by default so other bots can list and read it.
        if (oldVersion in 4 until 30) {
            db.execSQL("ALTER TABLE bots ADD COLUMN peer_open INTEGER NOT NULL DEFAULT 1")
        }
        // Piece 78: per-bot Always allowed rules. Empty means every action asks as today.
        if (oldVersion in 4 until 31) {
            db.execSQL("ALTER TABLE bots ADD COLUMN always_allow TEXT NOT NULL DEFAULT ''")
        }
        // Piece 81: draft cards stored with the chat. New table only; old tables stay.
        if (oldVersion < 34) createDraftCardsTable(db)
        // Piece 82: machine list and the machine that owns each job. Old jobs move to this phone.
        if (oldVersion < 35) {
            createMachinesTable(db)
            try {
                db.execSQL("ALTER TABLE run_queue ADD COLUMN machine_id TEXT NOT NULL DEFAULT ''")
                db.execSQL("ALTER TABLE run_queue ADD COLUMN machine_name TEXT NOT NULL DEFAULT ''")
                db.execSQL("ALTER TABLE run_queue ADD COLUMN machine_choice TEXT NOT NULL DEFAULT 'auto'")
                db.execSQL("ALTER TABLE run_queue ADD COLUMN machine_reason TEXT NOT NULL DEFAULT ''")
                db.execSQL("ALTER TABLE run_queue ADD COLUMN machine_lost INTEGER NOT NULL DEFAULT 0")
            } catch (e: Exception) { }
            val ownId = MachineIdentity.id(appContext)
            val ownName = MachineIdentity.name(appContext)
            try {
                db.execSQL("UPDATE run_queue SET machine_id = ?, machine_name = ?, machine_choice = 'this' WHERE machine_id IS NULL OR machine_id = '' OR machine_id = 'this'", arrayOf(ownId, ownName))
            } catch (e: Exception) { }
        }
        // Piece 83: real handoff queue. Old waiting jobs on another machine move to this phone.
        if (oldVersion < 36) {
            createHandoffsTable(db)
            try { db.execSQL("ALTER TABLE run_queue ADD COLUMN handoff_id TEXT NOT NULL DEFAULT ''") } catch (e: Exception) { }
            val ownId = MachineIdentity.id(appContext)
            val ownName = MachineIdentity.name(appContext)
            try {
                db.execSQL(
                    "UPDATE run_queue SET machine_id = ?, machine_name = ?, machine_choice = 'this', machine_reason = 'This job was waiting on another machine. It will run here now.', machine_lost = 0 WHERE status = 'queued' AND machine_id != '' AND machine_id != 'this' AND machine_id != ?",
                    arrayOf(ownId, ownName, ownId)
                )
            } catch (e: Exception) { }
        }
        // Piece 87: taught routines (recorded tool steps) in their own table.
        if (oldVersion < 38) createTaughtRoutinesTable(db)
        // Piece 85: channels. Every old row lands in Main (id 1), ids and history stay.
        if (oldVersion < 37) {
            createChannelsTable(db)
            addChannelColumn(db, "facts")
            addChannelColumn(db, "tasks")
            addChannelColumn(db, "chat_sessions")
            addChannelColumn(db, "draft_cards")
            addChannelColumn(db, "follow_ups")
            addChannelColumn(db, "scheduled_jobs")
            addChannelColumn(db, "job_results")
            addChannelColumn(db, "routine_runs")
            db.execSQL("UPDATE facts SET channel_id = 1 WHERE channel_id IS NULL OR channel_id = 0")
            db.execSQL("UPDATE tasks SET channel_id = 1 WHERE channel_id IS NULL OR channel_id = 0")
            db.execSQL("UPDATE chat_sessions SET channel_id = 1 WHERE channel_id IS NULL OR channel_id = 0")
            db.execSQL("UPDATE draft_cards SET channel_id = 1 WHERE channel_id IS NULL OR channel_id = 0")
            db.execSQL("UPDATE follow_ups SET channel_id = 1 WHERE channel_id IS NULL OR channel_id = 0")
            db.execSQL("UPDATE scheduled_jobs SET channel_id = 1 WHERE channel_id IS NULL OR channel_id = 0")
            db.execSQL("UPDATE job_results SET channel_id = 1 WHERE channel_id IS NULL OR channel_id = 0")
        }
        // Piece 79: per-connector account lists. Old single-account fields stay where they are.
        if (oldVersion < 32) createConnectorAccountsTable(db)
        // Piece 80: per-bot model and provider allowlists. Empty means the global list and every provider.
        if (oldVersion in 4 until 33) {
            db.execSQL("ALTER TABLE bots ADD COLUMN allowed_models TEXT NOT NULL DEFAULT ''")
            db.execSQL("ALTER TABLE bots ADD COLUMN allowed_providers TEXT NOT NULL DEFAULT ''")
        }
        // Piece 47: Approval Inbox provenance, risk, snooze and kept history.
        if (oldVersion in 6 until 16) {
            db.execSQL("ALTER TABLE approvals ADD COLUMN bot_id INTEGER NOT NULL DEFAULT 1")
            db.execSQL("ALTER TABLE approvals ADD COLUMN bot_name TEXT NOT NULL DEFAULT 'Rook'")
            db.execSQL("ALTER TABLE approvals ADD COLUMN chat TEXT NOT NULL DEFAULT 'Chat'")
            db.execSQL("ALTER TABLE approvals ADD COLUMN risk TEXT NOT NULL DEFAULT 'medium'")
            db.execSQL("ALTER TABLE approvals ADD COLUMN snooze_until INTEGER NOT NULL DEFAULT 0")
            createApprovalHistoryTable(db)
            db.execSQL("INSERT INTO approval_history (approval_id, what, target, bot_id, bot_name, chat, risk, action, at, snooze_until) SELECT id, what, target, bot_id, bot_name, chat, risk, status, CASE WHEN decided > 0 THEN decided ELSE made END, 0 FROM approvals WHERE status IN ('approved','denied')")
        }
    }

    private fun createBotTables(db: SQLiteDatabase) {
        db.execSQL("CREATE TABLE IF NOT EXISTS bots (id INTEGER PRIMARY KEY AUTOINCREMENT, name TEXT NOT NULL, job TEXT NOT NULL DEFAULT '', color TEXT NOT NULL DEFAULT 'blue', archived INTEGER NOT NULL DEFAULT 0, created_at INTEGER NOT NULL, notify INTEGER NOT NULL DEFAULT 1, lead INTEGER NOT NULL DEFAULT 0, model TEXT NOT NULL DEFAULT '', deny_apps TEXT NOT NULL DEFAULT '', deny_vault TEXT NOT NULL DEFAULT '', deny_tools TEXT NOT NULL DEFAULT '', instructions TEXT NOT NULL DEFAULT '', paused INTEGER NOT NULL DEFAULT 0, auto_review TEXT NOT NULL DEFAULT 'off', follow_up_auto_send INTEGER NOT NULL DEFAULT 0, peer_open INTEGER NOT NULL DEFAULT 1, section TEXT NOT NULL DEFAULT 'Bots', pinned INTEGER NOT NULL DEFAULT 0, hidden INTEGER NOT NULL DEFAULT 0, bot_order INTEGER NOT NULL DEFAULT 0, always_allow TEXT NOT NULL DEFAULT '', allowed_models TEXT NOT NULL DEFAULT '', allowed_providers TEXT NOT NULL DEFAULT '')")
        db.execSQL("CREATE TABLE IF NOT EXISTS skills (id INTEGER PRIMARY KEY AUTOINCREMENT, bot_id INTEGER NOT NULL DEFAULT 1, name TEXT NOT NULL, when_to_use TEXT NOT NULL DEFAULT '', steps TEXT NOT NULL, created_at INTEGER NOT NULL, updated_at INTEGER NOT NULL)")
        db.execSQL("CREATE TABLE IF NOT EXISTS bot_messages (id INTEGER PRIMARY KEY AUTOINCREMENT, bot_id INTEGER NOT NULL DEFAULT 1, role TEXT NOT NULL, content TEXT NOT NULL, created_at INTEGER NOT NULL, session_id INTEGER NOT NULL DEFAULT 0)")
        db.execSQL("CREATE TABLE IF NOT EXISTS chat_sessions (id INTEGER PRIMARY KEY AUTOINCREMENT, bot_id INTEGER NOT NULL DEFAULT 1, title TEXT NOT NULL DEFAULT 'New chat', pinned INTEGER NOT NULL DEFAULT 0, hidden INTEGER NOT NULL DEFAULT 0, unread INTEGER NOT NULL DEFAULT 0, created_at INTEGER NOT NULL, updated_at INTEGER NOT NULL, channel_id INTEGER NOT NULL DEFAULT 1)")
        db.execSQL("CREATE TABLE IF NOT EXISTS group_threads (id INTEGER PRIMARY KEY AUTOINCREMENT, name TEXT NOT NULL, bot_ids TEXT NOT NULL, created_at INTEGER NOT NULL, everyone_replies INTEGER NOT NULL DEFAULT 0, updated_at INTEGER NOT NULL DEFAULT 0)")
        db.execSQL("CREATE TABLE IF NOT EXISTS group_messages (id INTEGER PRIMARY KEY AUTOINCREMENT, thread_id INTEGER NOT NULL, bot_id INTEGER NOT NULL DEFAULT 0, sender_name TEXT NOT NULL, color TEXT NOT NULL DEFAULT 'blue', text TEXT NOT NULL, is_user INTEGER NOT NULL DEFAULT 0, created_at INTEGER NOT NULL)")
        db.execSQL("CREATE TABLE IF NOT EXISTS file_meta (name TEXT PRIMARY KEY, bot_id INTEGER NOT NULL DEFAULT 1, created_at INTEGER NOT NULL)")
        db.execSQL("INSERT OR IGNORE INTO bots (id, name, job, color, archived, created_at, lead) VALUES (1, 'Rook', 'Primary bot. Runs chat, memory, files and tools.', 'blue', 0, ?, 1)", arrayOf<Any>(System.currentTimeMillis()))
    }

    /** Per-bot Library items share the existing SQLite database. No new dependency. */
    private fun createLibraryTable(db: SQLiteDatabase) {
        db.execSQL("CREATE TABLE IF NOT EXISTS library_items (id INTEGER PRIMARY KEY AUTOINCREMENT, bot_id INTEGER NOT NULL DEFAULT 1, kind TEXT NOT NULL, title TEXT NOT NULL, ref TEXT NOT NULL DEFAULT '', preview TEXT NOT NULL DEFAULT '', created_at INTEGER NOT NULL, pinned INTEGER NOT NULL DEFAULT 0, updated_at INTEGER NOT NULL DEFAULT 0, source TEXT NOT NULL DEFAULT '', bytes INTEGER NOT NULL DEFAULT 0, mime TEXT NOT NULL DEFAULT '', chat_title TEXT NOT NULL DEFAULT '', turn_text TEXT NOT NULL DEFAULT '')")
    }

    private fun createConnectorAccountsTable(db: SQLiteDatabase) {
        db.execSQL("CREATE TABLE IF NOT EXISTS connector_accounts (connector TEXT PRIMARY KEY, accounts TEXT NOT NULL DEFAULT '[]', updated_at INTEGER NOT NULL DEFAULT 0)")
    }

    /** Piece 81: chat draft, sent, discarded and secret cards. No secret value is ever stored here. */
    private fun createDraftCardsTable(db: SQLiteDatabase) {
        db.execSQL("CREATE TABLE IF NOT EXISTS draft_cards (id TEXT PRIMARY KEY, bot_id INTEGER NOT NULL DEFAULT 1, session_id INTEGER NOT NULL DEFAULT 0, kind TEXT NOT NULL, status TEXT NOT NULL DEFAULT 'draft', target TEXT NOT NULL DEFAULT '', subject TEXT NOT NULL DEFAULT '', body TEXT NOT NULL DEFAULT '', action_json TEXT NOT NULL DEFAULT '{}', receipt TEXT NOT NULL DEFAULT '', hint TEXT NOT NULL DEFAULT '', raw TEXT NOT NULL DEFAULT '', created_at INTEGER NOT NULL, updated_at INTEGER NOT NULL, channel_id INTEGER NOT NULL DEFAULT 1)")
    }

    private fun createTeamsTables(db: SQLiteDatabase) {
        db.execSQL("CREATE TABLE IF NOT EXISTS teams (id INTEGER PRIMARY KEY AUTOINCREMENT, name TEXT NOT NULL, bot_ids TEXT NOT NULL, lead_id INTEGER NOT NULL DEFAULT -1, rules_json TEXT NOT NULL DEFAULT '', handoff TEXT NOT NULL DEFAULT '', created_at INTEGER NOT NULL, updated_at INTEGER NOT NULL)")
        db.execSQL("CREATE TABLE IF NOT EXISTS team_runs (id INTEGER PRIMARY KEY AUTOINCREMENT, team_id INTEGER NOT NULL, goal TEXT NOT NULL, result TEXT NOT NULL, table_json TEXT NOT NULL DEFAULT '[]', tokens TEXT NOT NULL DEFAULT '', cost TEXT NOT NULL DEFAULT '', status TEXT NOT NULL DEFAULT 'done', started_at INTEGER NOT NULL, finished_at INTEGER NOT NULL)")
        db.execSQL("CREATE TABLE IF NOT EXISTS team_messages (id INTEGER PRIMARY KEY AUTOINCREMENT, team_id INTEGER NOT NULL, bot_id INTEGER NOT NULL DEFAULT 0, sender_name TEXT NOT NULL DEFAULT '', color TEXT NOT NULL DEFAULT 'blue', text TEXT NOT NULL, is_user INTEGER NOT NULL DEFAULT 0, created_at INTEGER NOT NULL)")
    }

    private fun createVaultTable(db: SQLiteDatabase) {
        db.execSQL("CREATE TABLE IF NOT EXISTS vault_items (id INTEGER PRIMARY KEY AUTOINCREMENT, site TEXT NOT NULL, url TEXT NOT NULL DEFAULT '', username TEXT NOT NULL DEFAULT '', password_enc TEXT NOT NULL, note TEXT NOT NULL DEFAULT '', created_at INTEGER NOT NULL, updated_at INTEGER NOT NULL, bot_id INTEGER NOT NULL DEFAULT 1, kind TEXT NOT NULL DEFAULT 'login', name TEXT NOT NULL DEFAULT '', last_used_at INTEGER NOT NULL DEFAULT 0)")
        db.execSQL("CREATE TABLE IF NOT EXISTS vault_meta (key TEXT PRIMARY KEY, value TEXT NOT NULL)")
    }

    /** Custom model providers (piece 39). key_enc holds only AES-GCM ciphertext. */
    private fun createProviderTable(db: SQLiteDatabase) {
        db.execSQL("CREATE TABLE IF NOT EXISTS custom_providers (id INTEGER PRIMARY KEY AUTOINCREMENT, name TEXT NOT NULL, base_url TEXT NOT NULL, model TEXT NOT NULL, key_enc TEXT NOT NULL, enabled INTEGER NOT NULL DEFAULT 1, created_at INTEGER NOT NULL, updated_at INTEGER NOT NULL)")
    }

    /** Auto Review rules and the last-50 run log share the existing SQLite database. */
    private fun createAutoReviewTables(db: SQLiteDatabase) {
        db.execSQL("CREATE TABLE IF NOT EXISTS auto_review_rules (id INTEGER PRIMARY KEY AUTOINCREMENT, name TEXT NOT NULL, enabled INTEGER NOT NULL DEFAULT 1, action_type TEXT NOT NULL, match_text TEXT NOT NULL, outcome TEXT NOT NULL, created_at INTEGER NOT NULL, updated_at INTEGER NOT NULL)")
        db.execSQL("CREATE TABLE IF NOT EXISTS auto_review_log (id INTEGER PRIMARY KEY AUTOINCREMENT, at INTEGER NOT NULL, rule TEXT NOT NULL, action TEXT NOT NULL, outcome TEXT NOT NULL, source TEXT NOT NULL DEFAULT 'Auto Review (global)')")
    }

    private fun createAutomations(db: SQLiteDatabase) {
        db.execSQL("CREATE TABLE IF NOT EXISTS automation_tasks (id INTEGER PRIMARY KEY AUTOINCREMENT, title TEXT NOT NULL, kind TEXT NOT NULL, source TEXT NOT NULL, instruction TEXT NOT NULL, interval_minutes INTEGER NOT NULL, state TEXT NOT NULL DEFAULT 'active', created_at INTEGER NOT NULL, last_run_at INTEGER NOT NULL DEFAULT 0, last_status TEXT NOT NULL DEFAULT '', last_result TEXT NOT NULL DEFAULT '', next_run_at INTEGER NOT NULL DEFAULT 0)")
        db.execSQL("CREATE TABLE IF NOT EXISTS automation_runs (id INTEGER PRIMARY KEY AUTOINCREMENT, task_id INTEGER NOT NULL, started_at INTEGER NOT NULL, finished_at INTEGER NOT NULL DEFAULT 0, status TEXT NOT NULL DEFAULT 'queued', snapshot TEXT NOT NULL DEFAULT '', result TEXT NOT NULL DEFAULT '', steps TEXT NOT NULL DEFAULT '')")
    }

    // ---------- AutomationStore ----------

    override fun addAutomation(title: String, kind: String, source: String, instruction: String, intervalMinutes: Long, nextRunAt: Long, at: Long): Long {
        val v = ContentValues().apply {
            put("title", title); put("kind", kind); put("source", source); put("instruction", instruction)
            put("interval_minutes", intervalMinutes); put("state", AutomationState.ACTIVE); put("created_at", at)
            put("last_run_at", 0L); put("last_status", ""); put("last_result", ""); put("next_run_at", nextRunAt)
        }
        return writableDatabase.insert("automation_tasks", null, v)
    }

    private fun readAutomation(c: Cursor): AutomationTask = AutomationTask(
        c.getLong(0), c.getString(1), c.getString(2), c.getString(3), c.getString(4), c.getLong(5),
        c.getString(6), c.getLong(7), c.getLong(8), c.getString(9), c.getString(10), c.getLong(11)
    )

    override fun automations(): List<AutomationTask> {
        val out = mutableListOf<AutomationTask>()
        readableDatabase.query(
            "automation_tasks",
            arrayOf("id", "title", "kind", "source", "instruction", "interval_minutes", "state", "created_at", "last_run_at", "last_status", "last_result", "next_run_at"),
            null, null, null, null, "created_at DESC, id DESC"
        ).use { c -> while (c.moveToNext()) out.add(readAutomation(c)) }
        return out
    }

    override fun automation(id: Long): AutomationTask? {
        readableDatabase.query(
            "automation_tasks",
            arrayOf("id", "title", "kind", "source", "instruction", "interval_minutes", "state", "created_at", "last_run_at", "last_status", "last_result", "next_run_at"),
            "id = ?", arrayOf(id.toString()), null, null, null
        ).use { c -> return if (c.moveToFirst()) readAutomation(c) else null }
    }

    override fun updateAutomationState(id: Long, state: String) {
        val v = ContentValues().apply { put("state", state) }
        writableDatabase.update("automation_tasks", v, "id = ?", arrayOf(id.toString()))
    }

    override fun updateAutomationNextRun(id: Long, nextRunAt: Long) {
        val v = ContentValues().apply { put("next_run_at", nextRunAt) }
        writableDatabase.update("automation_tasks", v, "id = ?", arrayOf(id.toString()))
    }

    override fun updateAutomationAfterRun(id: Long, runAt: Long, status: String, result: String, nextRunAt: Long) {
        val v = ContentValues().apply {
            put("last_run_at", runAt); put("last_status", status); put("last_result", result.take(4000)); put("next_run_at", nextRunAt)
        }
        writableDatabase.update("automation_tasks", v, "id = ?", arrayOf(id.toString()))
    }

    override fun deleteAutomation(id: Long) {
        writableDatabase.delete("automation_tasks", "id = ?", arrayOf(id.toString()))
        writableDatabase.delete("automation_runs", "task_id = ?", arrayOf(id.toString()))
    }

    override fun addAutomationRun(taskId: Long, startedAt: Long): Long {
        val v = ContentValues().apply {
            put("task_id", taskId); put("started_at", startedAt); put("finished_at", 0L)
            put("status", AutomationRunStatus.QUEUED); put("snapshot", ""); put("result", ""); put("steps", "")
        }
        return writableDatabase.insert("automation_runs", null, v)
    }

    override fun updateAutomationRun(id: Long, status: String, snapshot: String?, result: String?, steps: String?, finishedAt: Long) {
        val cur = automationRun(id) ?: return
        val v = ContentValues().apply {
            put("status", status)
            put("snapshot", snapshot ?: cur.snapshot)
            put("result", result ?: cur.result)
            put("steps", steps ?: cur.steps)
            put("finished_at", if (finishedAt > 0) finishedAt else cur.finishedAt)
        }
        writableDatabase.update("automation_runs", v, "id = ?", arrayOf(id.toString()))
    }

    private fun readAutomationRun(c: Cursor): AutomationRun = AutomationRun(
        c.getLong(0), c.getLong(1), c.getLong(2), c.getLong(3), c.getString(4), c.getString(5), c.getString(6), c.getString(7)
    )

    override fun automationRun(id: Long): AutomationRun? {
        readableDatabase.query(
            "automation_runs",
            arrayOf("id", "task_id", "started_at", "finished_at", "status", "snapshot", "result", "steps"),
            "id = ?", arrayOf(id.toString()), null, null, null
        ).use { c -> return if (c.moveToFirst()) readAutomationRun(c) else null }
    }

    override fun automationRuns(taskId: Long, limit: Int): List<AutomationRun> {
        val out = mutableListOf<AutomationRun>()
        readableDatabase.query(
            "automation_runs",
            arrayOf("id", "task_id", "started_at", "finished_at", "status", "snapshot", "result", "steps"),
            "task_id = ?", arrayOf(taskId.toString()), null, null, "started_at DESC, id DESC", limit.toString()
        ).use { c -> while (c.moveToNext()) out.add(readAutomationRun(c)) }
        return out
    }

    override fun previousAutomationSnapshot(taskId: Long, excludeRunId: Long): String {
        readableDatabase.query(
            "automation_runs", arrayOf("snapshot"),
            "task_id = ? AND id != ? AND snapshot != ''", arrayOf(taskId.toString(), excludeRunId.toString()),
            null, null, "started_at DESC, id DESC", "1"
        ).use { c -> return if (c.moveToFirst()) c.getString(0) else "" }
    }

    private fun createJobs(db: SQLiteDatabase) {
        db.execSQL("CREATE TABLE IF NOT EXISTS scheduled_jobs (id INTEGER PRIMARY KEY AUTOINCREMENT, unique_name TEXT NOT NULL UNIQUE, when_text TEXT NOT NULL, what_text TEXT NOT NULL, run_at INTEGER NOT NULL, periodic INTEGER NOT NULL, interval_minutes INTEGER NOT NULL, next_run_at INTEGER NOT NULL, active INTEGER NOT NULL DEFAULT 1, created_at INTEGER NOT NULL, channel_id INTEGER NOT NULL DEFAULT 1)")
        db.execSQL("CREATE TABLE IF NOT EXISTS job_results (id INTEGER PRIMARY KEY AUTOINCREMENT, job_id INTEGER NOT NULL, job_text TEXT NOT NULL, result_text TEXT NOT NULL, created_at INTEGER NOT NULL, delivered INTEGER NOT NULL DEFAULT 0, notified INTEGER NOT NULL DEFAULT 0, channel_id INTEGER NOT NULL DEFAULT 1)")
    }

    override fun addJob(uniqueName: String, whenText: String, what: String, runAt: Long, periodic: Boolean, intervalMinutes: Long, nextRunAt: Long, at: Long): Long = addJobForChannel(uniqueName, whenText, what, runAt, periodic, intervalMinutes, nextRunAt, at, ChannelRules.DEFAULT_ID)

    private fun readJob(c: Cursor): ScheduledJob = ScheduledJob(
        c.getLong(0), c.getString(1), c.getString(2), c.getString(3), c.getLong(4),
        c.getInt(5) != 0, c.getLong(6), c.getLong(7), c.getInt(8) != 0, c.getLong(9), c.getLong(10)
    )

    override fun addJobForChannel(uniqueName: String, whenText: String, what: String, runAt: Long, periodic: Boolean, intervalMinutes: Long, nextRunAt: Long, at: Long, channelId: Long): Long {
        val v = ContentValues().apply {
            put("unique_name", uniqueName); put("when_text", whenText); put("what_text", what)
            put("run_at", runAt); put("periodic", if (periodic) 1 else 0); put("interval_minutes", intervalMinutes)
            put("next_run_at", nextRunAt); put("active", 1); put("created_at", at); put("channel_id", channelId.takeIf { it > 0L } ?: ChannelRules.DEFAULT_ID)
        }
        return writableDatabase.insert("scheduled_jobs", null, v)
    }

    override fun activeJobs(): List<ScheduledJob> = activeJobsForChannel(ChannelRules.DEFAULT_ID)

    override fun activeJobsForChannel(channelId: Long): List<ScheduledJob> {
        val out = mutableListOf<ScheduledJob>()
        readableDatabase.query("scheduled_jobs", arrayOf("id", "unique_name", "when_text", "what_text", "run_at", "periodic", "interval_minutes", "next_run_at", "active", "created_at", "channel_id"), "active = 1 AND channel_id = ?", arrayOf(channelId.toString()), null, null, "created_at DESC, id DESC").use { c ->
            while (c.moveToNext()) out.add(readJob(c))
        }
        return out
    }

    override fun job(id: Long): ScheduledJob? {
        readableDatabase.query("scheduled_jobs", arrayOf("id", "unique_name", "when_text", "what_text", "run_at", "periodic", "interval_minutes", "next_run_at", "active", "created_at", "channel_id"), "id = ?", arrayOf(id.toString()), null, null, null).use { c ->
            return if (c.moveToFirst()) readJob(c) else null
        }
    }

    override fun activeCount(): Int {
        readableDatabase.rawQuery("SELECT COUNT(*) FROM scheduled_jobs WHERE active = 1", null).use { c ->
            return if (c.moveToFirst()) c.getInt(0) else 0
        }
    }

    override fun updateNextRun(id: Long, nextRunAt: Long) {
        val v = ContentValues().apply { put("next_run_at", nextRunAt) }
        writableDatabase.update("scheduled_jobs", v, "id = ?", arrayOf(id.toString()))
    }

    override fun deactivateJob(id: Long) {
        val v = ContentValues().apply { put("active", 0) }
        writableDatabase.update("scheduled_jobs", v, "id = ?", arrayOf(id.toString()))
    }

    override fun addResult(jobId: Long, jobText: String, resultText: String, at: Long): Long = addResultForChannel(jobId, jobText, resultText, at, ChannelRules.DEFAULT_ID)

    override fun addResultForChannel(jobId: Long, jobText: String, resultText: String, at: Long, channelId: Long): Long {
        val v = ContentValues().apply {
            put("job_id", jobId); put("job_text", jobText); put("result_text", resultText)
            put("created_at", at); put("delivered", 0); put("notified", 0); put("channel_id", channelId.takeIf { it > 0L } ?: ChannelRules.DEFAULT_ID)
        }
        return writableDatabase.insert("job_results", null, v)
    }

    private fun readResult(c: Cursor): JobResult = JobResult(
        c.getLong(0), c.getLong(1), c.getString(2), c.getString(3), c.getLong(4), c.getInt(5) != 0, c.getInt(6) != 0, c.getLong(7)
    )

    override fun pendingResults(): List<JobResult> = pendingResultsForChannel(ChannelRules.DEFAULT_ID)

    override fun pendingResultsForChannel(channelId: Long): List<JobResult> {
        val out = mutableListOf<JobResult>()
        readableDatabase.query("job_results", arrayOf("id", "job_id", "job_text", "result_text", "created_at", "delivered", "notified", "channel_id"), "delivered = 0 AND channel_id = ?", arrayOf(channelId.toString()), null, null, "created_at ASC, id ASC").use { c ->
            while (c.moveToNext()) out.add(readResult(c))
        }
        return out
    }

    override fun result(id: Long): JobResult? {
        readableDatabase.query("job_results", arrayOf("id", "job_id", "job_text", "result_text", "created_at", "delivered", "notified"), "id = ?", arrayOf(id.toString()), null, null, null).use { c ->
            return if (c.moveToFirst()) readResult(c) else null
        }
    }

    override fun markResultDelivered(id: Long) {
        val v = ContentValues().apply { put("delivered", 1) }
        writableDatabase.update("job_results", v, "id = ?", arrayOf(id.toString()))
    }

    override fun markResultNotified(id: Long) {
        val v = ContentValues().apply { put("notified", 1) }
        writableDatabase.update("job_results", v, "id = ?", arrayOf(id.toString()))
    }

    // ---------- Piece 85: channels ----------
    private fun readChannel(c: Cursor): Channel = Channel(c.getLong(0), c.getString(1), c.getString(2), c.getLong(3), c.getLong(4), c.getLong(5))

    override fun channels(): List<Channel> {
        val out = mutableListOf<Channel>()
        try {
            readableDatabase.query("channels", arrayOf("id", "name", "instructions", "created_at", "updated_at", "last_used_at"), null, null, null, null, "id ASC").use { c ->
                while (c.moveToNext()) out.add(readChannel(c))
            }
        } catch (e: Exception) { }
        if (out.isEmpty()) return listOf(Channel(ChannelRules.DEFAULT_ID, ChannelRules.DEFAULT_NAME))
        return ChannelRules.recentFirst(out)
    }

    override fun channel(id: Long): Channel? = channels().firstOrNull { it.id == id }

    override fun ensureDefaultChannel(at: Long): Long {
        createChannelsTable(writableDatabase)
        return ChannelRules.DEFAULT_ID
    }

    override fun createChannel(name: String, instructions: String, at: Long): Long {
        createChannelsTable(writableDatabase)
        val clean = ChannelRules.cleanName(name).ifBlank { ChannelRules.DEFAULT_NAME }
        val existing = writableDatabase.rawQuery("SELECT id FROM channels WHERE lower(name) = lower(?) LIMIT 1", arrayOf(clean)).use { c -> if (c.moveToFirst()) c.getLong(0) else 0L }
        if (existing > 0L) return existing
        val v = ContentValues().apply {
            put("name", clean); put("instructions", ChannelRules.cleanAbout(instructions)); put("created_at", at); put("updated_at", at); put("last_used_at", 0L)
        }
        return writableDatabase.insert("channels", null, v)
    }

    override fun updateChannel(id: Long, name: String, instructions: String, at: Long): Boolean {
        if (id <= 0L) return false
        val clean = ChannelRules.cleanName(name).ifBlank { ChannelRules.DEFAULT_NAME }
        val v = ContentValues().apply { put("name", clean); put("instructions", ChannelRules.cleanAbout(instructions)); put("updated_at", at) }
        return writableDatabase.update("channels", v, "id = ?", arrayOf(id.toString())) > 0
    }

    override fun touchChannel(id: Long, at: Long) {
        try {
            val v = ContentValues().apply { put("last_used_at", at); put("updated_at", at) }
            writableDatabase.update("channels", v, "id = ?", arrayOf(id.toString()))
        } catch (e: Exception) { }
    }

    override fun addFact(text: String, source: String, at: Long): Long = addFactFor(BotRules.ROOK_ID, text, source, at)
    override fun addFactFor(botId: Long, text: String, source: String, at: Long): Long = addFactForChannel(botId, ChannelRules.DEFAULT_ID, text, source, at)

    override fun addFactForChannel(botId: Long, channelId: Long, text: String, source: String, at: Long): Long {
        val v = ContentValues().apply {
            put("text", text); put("learned_at", at); put("source", source); put("bot_id", botId); put("channel_id", channelId.takeIf { it > 0L } ?: ChannelRules.DEFAULT_ID)
        }
        return writableDatabase.insert("facts", null, v)
    }

    override fun facts(): List<Fact> = factsFor(BotRules.ROOK_ID)
    override fun factsFor(botId: Long): List<Fact> = factsForChannel(botId, ChannelRules.DEFAULT_ID)

    override fun factsForChannel(botId: Long, channelId: Long): List<Fact> {
        val out = mutableListOf<Fact>()
        readableDatabase.query("facts", arrayOf("id", "text", "learned_at", "source", "channel_id"), "bot_id = ? AND channel_id = ?", arrayOf(botId.toString(), channelId.toString()), null, null, "learned_at DESC, id DESC").use { c ->
            while (c.moveToNext()) out.add(Fact(c.getLong(0), c.getString(1), c.getLong(2), c.getString(3), c.getLong(4)))
        }
        return out
    }

    override fun deleteFact(id: Long) {
        writableDatabase.delete("facts", "id = ?", arrayOf(id.toString()))
    }

    override fun addTask(text: String, at: Long): Long = addTaskFor(BotRules.ROOK_ID, text, at)
    override fun addTaskFor(botId: Long, text: String, at: Long): Long = addTaskForChannel(botId, ChannelRules.DEFAULT_ID, text, at)

    override fun addTaskForChannel(botId: Long, channelId: Long, text: String, at: Long): Long {
        val v = ContentValues().apply {
            put("text", text); put("status", TaskStatus.OPEN); put("done", ""); put("updated_at", at); put("bot_id", botId); put("channel_id", channelId.takeIf { it > 0L } ?: ChannelRules.DEFAULT_ID)
        }
        return writableDatabase.insert("tasks", null, v)
    }

    override fun openTasks(): List<TaskItem> = openTasksFor(BotRules.ROOK_ID)
    override fun openTasksFor(botId: Long): List<TaskItem> = openTasksForChannel(botId, ChannelRules.DEFAULT_ID)

    override fun openTasksForChannel(botId: Long, channelId: Long): List<TaskItem> {
        val out = mutableListOf<TaskItem>()
        readableDatabase.query(
            "tasks", arrayOf("id", "text", "status", "done", "updated_at", "channel_id"),
            "bot_id = ? AND channel_id = ? AND status IN (?, ?)", arrayOf(botId.toString(), channelId.toString(), TaskStatus.OPEN, TaskStatus.WORKING), null, null, "updated_at DESC, id DESC"
        ).use { c ->
            while (c.moveToNext()) out.add(TaskItem(c.getLong(0), c.getString(1), c.getString(2), c.getString(3), c.getLong(4), c.getLong(5)))
        }
        return out
    }

    override fun updateTask(id: Long, status: String, done: String, at: Long) {
        val v = ContentValues().apply {
            put("status", status); put("done", done); put("updated_at", at)
        }
        writableDatabase.update("tasks", v, "id = ?", arrayOf(id.toString()))
    }

    override fun addMessage(role: String, content: String, at: Long) = addMessageFor(BotRules.ROOK_ID, role, content, at)

    override fun addMessageFor(botId: Long, role: String, content: String, at: Long) {
        val sid = ensureSession(botId, at)
        addMessageForSession(botId, sid, role, content, at)
    }

    override fun addMessageForSession(botId: Long, sessionId: Long, role: String, content: String, at: Long) {
        var sid = sessionId
        if (sid <= 0L) sid = ensureSession(botId, at)
        val v = ContentValues().apply {
            put("bot_id", botId); put("role", role); put("content", content); put("created_at", at); put("session_id", sid)
        }
        writableDatabase.insert("bot_messages", null, v)
        val s = session(sid)
        val nextTitle = if (s != null && s.title == "New chat" && role == "user") ChatOrgRules.suggestTitle(content) else (s?.title ?: "New chat")
        val unread = (s?.unread ?: 0) + (if (role == "assistant") 1 else 0)
        val upd = ContentValues().apply {
            put("title", nextTitle); put("updated_at", at); put("unread", unread)
        }
        writableDatabase.update("chat_sessions", upd, "id = ?", arrayOf(sid.toString()))
    }

    override fun recentMessagesInSession(sessionId: Long, limit: Int): List<ChatMessage> {
        val out = mutableListOf<ChatMessage>()
        readableDatabase.query(
            "bot_messages", arrayOf("role", "content", "created_at"), "session_id = ?", arrayOf(sessionId.toString()), null, null, "id DESC", limit.toString()
        ).use { c: Cursor ->
            while (c.moveToNext()) out.add(ChatMessage(c.getString(0), c.getString(1), at = c.getLong(2)))
        }
        out.reverse()
        return out
    }

    override fun sessions(includeHidden: Boolean): List<ChatSession> = sessionsInChannel(ChannelRules.DEFAULT_ID, includeHidden)

    override fun sessionsInChannel(channelId: Long, includeHidden: Boolean): List<ChatSession> {
        val out = mutableListOf<ChatSession>()
        val where = if (includeHidden) "channel_id = ?" else "channel_id = ? AND hidden = 0"
        readableDatabase.query("chat_sessions", arrayOf("id", "bot_id", "title", "pinned", "hidden", "unread", "created_at", "updated_at", "channel_id"), where, arrayOf(channelId.toString()), null, null, "pinned DESC, updated_at DESC, id DESC").use { c ->
            while (c.moveToNext()) {
                val id = c.getLong(0)
                var last = ""
                readableDatabase.rawQuery("SELECT content FROM bot_messages WHERE session_id = ? ORDER BY id DESC LIMIT 1", arrayOf(id.toString())).use { m ->
                    if (m.moveToFirst()) last = m.getString(0)
                }
                out.add(ChatSession(id, c.getLong(1), c.getString(2), c.getInt(3) != 0, c.getInt(4) != 0, c.getInt(5), c.getLong(6), c.getLong(7), last, c.getLong(8)))
            }
        }
        return out
    }

    override fun session(id: Long): ChatSession? {
        readableDatabase.query("chat_sessions", arrayOf("id", "bot_id", "title", "pinned", "hidden", "unread", "created_at", "updated_at", "channel_id"), "id = ?", arrayOf(id.toString()), null, null, null).use { c ->
            if (!c.moveToFirst()) return null
            var last = ""
            readableDatabase.rawQuery("SELECT content FROM bot_messages WHERE session_id = ? ORDER BY id DESC LIMIT 1", arrayOf(id.toString())).use { m -> if (m.moveToFirst()) last = m.getString(0) }
            return ChatSession(c.getLong(0), c.getLong(1), c.getString(2), c.getInt(3) != 0, c.getInt(4) != 0, c.getInt(5), c.getLong(6), c.getLong(7), last, c.getLong(8))
        }
    }

    override fun ensureSession(botId: Long, at: Long): Long = ensureSessionInChannel(botId, ChannelRules.DEFAULT_ID, at)

    override fun ensureSessionInChannel(botId: Long, channelId: Long, at: Long): Long {
        readableDatabase.rawQuery("SELECT id FROM chat_sessions WHERE bot_id = ? AND channel_id = ? AND hidden = 0 ORDER BY updated_at DESC, id DESC LIMIT 1", arrayOf(botId.toString(), channelId.toString())).use { c ->
            if (c.moveToFirst()) return c.getLong(0)
        }
        return createSessionInChannel(botId, channelId, "New chat", at)
    }

    override fun createSession(botId: Long, title: String, at: Long): Long = createSessionInChannel(botId, ChannelRules.DEFAULT_ID, title, at)

    override fun createSessionInChannel(botId: Long, channelId: Long, title: String, at: Long): Long {
        val v = ContentValues().apply {
            put("bot_id", botId); put("title", title.trim().take(ChatOrgRules.MAX_TITLE).ifBlank { "New chat" })
            put("pinned", 0); put("hidden", 0); put("unread", 0); put("created_at", at); put("updated_at", at)
            put("channel_id", channelId.takeIf { it > 0L } ?: ChannelRules.DEFAULT_ID)
        }
        return writableDatabase.insert("chat_sessions", null, v)
    }

    override fun renameSession(id: Long, title: String, at: Long) {
        val v = ContentValues().apply { put("title", title.trim().take(ChatOrgRules.MAX_TITLE).ifBlank { "New chat" }); put("updated_at", at) }
        writableDatabase.update("chat_sessions", v, "id = ?", arrayOf(id.toString()))
    }

    override fun pinSession(id: Long, pinned: Boolean, at: Long) {
        val v = ContentValues().apply { put("pinned", if (pinned) 1 else 0); put("updated_at", at) }
        writableDatabase.update("chat_sessions", v, "id = ?", arrayOf(id.toString()))
    }

    override fun hideSession(id: Long, hidden: Boolean, at: Long) {
        val v = ContentValues().apply { put("hidden", if (hidden) 1 else 0); put("updated_at", at) }
        writableDatabase.update("chat_sessions", v, "id = ?", arrayOf(id.toString()))
    }

    override fun markSessionRead(id: Long) {
        val v = ContentValues().apply { put("unread", 0) }
        writableDatabase.update("chat_sessions", v, "id = ?", arrayOf(id.toString()))
    }

    override fun markSessionUnread(id: Long, unread: Int, at: Long) {
        val v = ContentValues().apply { put("unread", unread.coerceAtLeast(0)); put("updated_at", at) }
        writableDatabase.update("chat_sessions", v, "id = ?", arrayOf(id.toString()))
    }

    override fun deleteSession(id: Long) {
        // Delete the chat and its messages only. Bot memory (facts, tasks, skills) stays.
        writableDatabase.delete("bot_messages", "session_id = ?", arrayOf(id.toString()))
        try { writableDatabase.delete("draft_cards", "session_id = ?", arrayOf(id.toString())) } catch (e: Exception) { }
        writableDatabase.delete("chat_sessions", "id = ?", arrayOf(id.toString()))
    }

    fun setBotOrg(id: Long, section: String? = null, pinned: Boolean? = null, hidden: Boolean? = null, order: Int? = null) {
        val v = ContentValues()
        if (section != null) v.put("section", ChatOrgRules.sectionName(section))
        if (pinned != null) v.put("pinned", if (pinned) 1 else 0)
        if (hidden != null) v.put("hidden", if (hidden) 1 else 0)
        if (order != null) v.put("bot_order", order)
        if (v.size() > 0) writableDatabase.update("bots", v, "id = ?", arrayOf(id.toString()))
    }

    override fun recentMessages(limit: Int): List<ChatMessage> = recentMessagesFor(BotRules.ROOK_ID, limit)

    /** Newest-first user messages across all bots, for the side menu's past chat titles. */
    fun recentChatTitleRows(limit: Int = 40): List<ChatTitleRow> {
        val out = mutableListOf<ChatTitleRow>()
        readOnlySafe {
            readableDatabase.rawQuery(
                "SELECT m.bot_id, COALESCE(b.name, 'Rook'), m.content, m.created_at FROM bot_messages m LEFT JOIN bots b ON b.id = m.bot_id WHERE m.role = 'user' ORDER BY m.created_at DESC, m.id DESC LIMIT ?",
                arrayOf(limit.toString())
            ).use { c ->
                while (c.moveToNext()) out.add(ChatTitleRow(c.getLong(0), c.getString(1), c.getString(2), c.getLong(3)))
            }
        }
        return out
    }

    private fun readOnlySafe(block: () -> Unit) {
        try { block() } catch (e: Exception) { }
    }

    override fun recentMessagesFor(botId: Long, limit: Int): List<ChatMessage> {
        val out = mutableListOf<ChatMessage>()
        readableDatabase.query(
            "bot_messages", arrayOf("role", "content", "created_at"), "bot_id = ?", arrayOf(botId.toString()), null, null, "id DESC", limit.toString()
        ).use { c: Cursor ->
            while (c.moveToNext()) out.add(ChatMessage(c.getString(0), c.getString(1), at = c.getLong(2)))
        }
        out.reverse()
        return out
    }

    override fun recentMessagesForChannel(botId: Long, channelId: Long, limit: Int): List<ChatMessage> {
        val out = mutableListOf<ChatMessage>()
        readableDatabase.rawQuery(
            "SELECT m.role, m.content, m.created_at FROM bot_messages m JOIN chat_sessions s ON s.id = m.session_id WHERE m.bot_id = ? AND s.channel_id = ? ORDER BY m.id DESC LIMIT ?",
            arrayOf(botId.toString(), channelId.toString(), limit.toString())
        ).use { c: Cursor ->
            while (c.moveToNext()) out.add(ChatMessage(c.getString(0), c.getString(1), at = c.getLong(2)))
        }
        out.reverse()
        return out
    }

    override fun addNote(text: String, at: Long) {
        val v = ContentValues().apply {
            put("text", text); put("created_at", at)
        }
        writableDatabase.insert("notes", null, v)
    }

    override fun notes(): List<Note> {
        val out = mutableListOf<Note>()
        readableDatabase.query("notes", arrayOf("id", "text", "created_at"), null, null, null, null, "created_at DESC, id DESC").use { c ->
            while (c.moveToNext()) out.add(Note(c.getLong(0), c.getString(1), c.getLong(2)))
        }
        return out
    }

    // ---------- Bots, skills, groups, library metadata (v1.3.0) ----------

    private val botCols = arrayOf("id", "name", "job", "color", "archived", "created_at", "notify", "lead", "model", "deny_apps", "deny_vault", "deny_tools", "instructions", "paused", "auto_review", "follow_up_auto_send", "peer_open", "section", "pinned", "hidden", "bot_order", "always_allow", "allowed_models", "allowed_providers")

    private fun readBot(c: Cursor) = Bot(c.getLong(0), c.getString(1), c.getString(2), c.getString(3), c.getInt(4) != 0, c.getLong(5), c.getInt(6) != 0, c.getInt(7) != 0, c.getString(8), c.getString(9), c.getString(10), c.getString(11), c.getString(12), c.getInt(13) != 0, AutoReviewRules.normalizeMode(c.getString(14)), c.getInt(15) != 0, c.getInt(16) != 0, c.getString(17), c.getInt(18) != 0, c.getInt(19) != 0, c.getInt(20), c.getString(21), c.getString(22), c.getString(23))

    override fun permissionBot(id: Long): Bot? = bot(id)

    fun bots(): List<Bot> {
        val out = mutableListOf<Bot>()
        readableDatabase.query("bots", botCols, null, null, null, null, "id ASC").use { c ->
            while (c.moveToNext()) out.add(readBot(c))
        }
        if (out.isEmpty()) {
            createBotTables(writableDatabase)
            return bots()
        }
        return out
    }

    fun bot(id: Long): Bot? {
        readableDatabase.query("bots", botCols, "id = ?", arrayOf(id.toString()), null, null, null).use { c ->
            return if (c.moveToFirst()) readBot(c) else null
        }
    }

    /** Marks one bot as the lead. Every other bot loses the lead flag. */
    fun setLead(id: Long) {
        val exists = bot(id) != null
        if (!exists) return
        val db = writableDatabase
        db.beginTransaction()
        try {
            db.execSQL("UPDATE bots SET lead = 0 WHERE lead <> 0")
            db.execSQL("UPDATE bots SET lead = 1 WHERE id = ?", arrayOf<Any>(id))
            db.setTransactionSuccessful()
        } finally {
            db.endTransaction()
        }
    }

    /** Keeps exactly one lead if a lead was archived or removed; Rook is the fallback. */
    fun ensureLead() {
        val bots = bots()
        if (bots.any { it.lead }) return
        val fallback = bots.firstOrNull { it.id == BotRules.ROOK_ID } ?: bots.firstOrNull() ?: return
        setLead(fallback.id)
    }

    fun addBot(name: String, job: String, color: String, at: Long, notify: Boolean = true, model: String = "", denyApps: String = "", denyVault: String = "", denyTools: String = "", instructions: String = "", paused: Boolean = false, autoReview: String = AutoReviewRules.MODE_OFF, followUpAutoSend: Boolean = false, peerOpen: Boolean = true, alwaysAllow: String = "", allowedModels: String = "", allowedProviders: String = ""): Long {
        val v = ContentValues().apply {
            put("name", name); put("job", job); put("color", color); put("archived", 0); put("created_at", at); put("notify", if (notify) 1 else 0); put("model", model.trim())
            put("deny_apps", BotPermissions.encodeDeny(BotPermissions.parseDeny(denyApps)))
            put("deny_vault", BotPermissions.encodeDeny(BotPermissions.parseDeny(denyVault)))
            put("deny_tools", BotPermissions.encodeDeny(BotPermissions.parseDeny(denyTools)))
            put("instructions", instructions.trim()); put("paused", if (paused) 1 else 0); put("auto_review", AutoReviewRules.normalizeMode(autoReview)); put("follow_up_auto_send", if (followUpAutoSend) 1 else 0); put("peer_open", if (peerOpen) 1 else 0); put("always_allow", AlwaysAllowRules.encode(AlwaysAllowRules.parse(alwaysAllow)))
            put("allowed_models", normalizeAllowlistRaw(allowedModels)); put("allowed_providers", normalizeAllowlistRaw(allowedProviders))
        }
        return writableDatabase.insert("bots", null, v)
    }

    private fun normalizeAllowlistRaw(raw: String?): String {
        val txt = raw.orEmpty().trim()
        if (txt.isEmpty()) return ""
        val parts = BotModelAllowlist.parse(txt)
        if (parts.size == 1 && parts[0] == BotModelAllowlist.NONE) return BotModelAllowlist.NONE
        return BotModelAllowlist.encode(parts)
    }

    /** A null model keeps the existing override; an empty string clears it. Null deny lists, instructions and paused keep old values. */
    fun updateBot(id: Long, name: String, job: String, color: String, notify: Boolean = true, model: String? = null, denyApps: String? = null, denyVault: String? = null, denyTools: String? = null, instructions: String? = null, paused: Boolean? = null, autoReview: String? = null, followUpAutoSend: Boolean? = null, peerOpen: Boolean? = null, alwaysAllow: String? = null, allowedModels: String? = null, allowedProviders: String? = null) {
        val v = ContentValues().apply {
            put("name", name); put("job", job); put("color", color); put("notify", if (notify) 1 else 0)
            if (model != null) put("model", model.trim())
            if (denyApps != null) put("deny_apps", BotPermissions.encodeDeny(BotPermissions.parseDeny(denyApps)))
            if (denyVault != null) put("deny_vault", BotPermissions.encodeDeny(BotPermissions.parseDeny(denyVault)))
            if (denyTools != null) put("deny_tools", BotPermissions.encodeDeny(BotPermissions.parseDeny(denyTools)))
            if (instructions != null) put("instructions", instructions.trim())
            if (paused != null) put("paused", if (paused) 1 else 0)
            if (autoReview != null) put("auto_review", AutoReviewRules.normalizeMode(autoReview))
            if (followUpAutoSend != null) put("follow_up_auto_send", if (followUpAutoSend) 1 else 0)
            if (peerOpen != null) put("peer_open", if (peerOpen) 1 else 0)
            if (alwaysAllow != null) put("always_allow", AlwaysAllowRules.encode(AlwaysAllowRules.parse(alwaysAllow)))
            if (allowedModels != null) put("allowed_models", normalizeAllowlistRaw(allowedModels))
            if (allowedProviders != null) put("allowed_providers", normalizeAllowlistRaw(allowedProviders))
        }
        writableDatabase.update("bots", v, "id = ?", arrayOf(id.toString()))
    }

    /** Piece 79: full per-connector account state as one JSON object; old single fields are kept elsewhere. */
    fun connectorAccountsRaw(): String {
        val o = JSONObject()
        readableDatabase.rawQuery("SELECT connector, accounts, updated_at FROM connector_accounts", null).use { c ->
            while (c.moveToNext()) {
                val connector = c.getString(0)
                if (connector !in ConnectorAccounts.KEYS) continue
                val arr = try { JSONArray(c.getString(1)) } catch (e: Exception) { JSONArray() }
                o.put(connector, JSONObject().put("accounts", arr).put("updatedAt", c.getLong(2)))
            }
        }
        for (k in ConnectorAccounts.KEYS) if (!o.has(k)) o.put(k, JSONObject().put("accounts", JSONArray()).put("updatedAt", 0L))
        return o.toString()
    }

    fun saveConnectorAccountsRaw(raw: String) {
        val state = ConnectorAccounts.normalizeState(try { JSONObject(raw) } catch (e: Exception) { JSONObject() })
        val db = writableDatabase
        db.beginTransaction()
        try {
            for (k in ConnectorAccounts.KEYS) {
                val list = state[k] ?: ConnectorAccounts.emptyConnector()
                val arr = JSONArray()
                for (a in list.accounts) arr.put(ConnectorAccounts.accountJson(a, includeSignedIn = true))
                val v = ContentValues().apply {
                    put("connector", k); put("accounts", arr.toString()); put("updated_at", list.updatedAt)
                }
                db.insertWithOnConflict("connector_accounts", null, v, SQLiteDatabase.CONFLICT_REPLACE)
            }
            db.setTransactionSuccessful()
        } finally {
            db.endTransaction()
        }
    }

    override fun alwaysAllowRaw(botId: Long): String = try { bot(botId)?.alwaysAllow.orEmpty() } catch (e: Exception) { "" }

    fun addAlwaysAllowRule(botId: Long, rule: AlwaysAllowRule): Boolean {
        if (AlwaysAllowRules.isNever(rule.tool)) return false
        val next = AlwaysAllowRules.addRule(alwaysAllowRaw(botId), rule)
        val v = ContentValues().apply { put("always_allow", next) }
        return writableDatabase.update("bots", v, "id = ?", arrayOf(botId.toString())) > 0
    }

    fun removeAlwaysAllowRule(botId: Long, key: String): Boolean {
        val cur = alwaysAllowRaw(botId)
        val next = AlwaysAllowRules.removeRule(cur, key)
        if (next == cur) return false
        val v = ContentValues().apply { put("always_allow", next) }
        return writableDatabase.update("bots", v, "id = ?", arrayOf(botId.toString())) > 0
    }

    fun clearAlwaysAllowRules(botId: Long): Boolean {
        val cur = alwaysAllowRaw(botId)
        if (AlwaysAllowRules.parse(cur).isEmpty()) return false
        val v = ContentValues().apply { put("always_allow", "[]") }
        return writableDatabase.update("bots", v, "id = ?", arrayOf(botId.toString())) > 0
    }

    fun setBotPaused(id: Long, paused: Boolean) {
        val v = ContentValues().apply { put("paused", if (paused) 1 else 0) }
        writableDatabase.update("bots", v, "id = ?", arrayOf(id.toString()))
    }

    override fun isBotPaused(id: Long): Boolean {
        readableDatabase.rawQuery("SELECT paused FROM bots WHERE id = ?", arrayOf(id.toString())).use { c ->
            return c.moveToFirst() && c.getInt(0) != 0
        }
    }

    /** Clears any bot that pointed at a changed or removed custom provider. Returns rows changed. */
    fun clearBotsUsingModel(providerKey: String): Int {
        val want = providerKey.trim().lowercase(java.util.Locale.US)
        if (want.isEmpty()) return 0
        val ids = mutableListOf<Long>()
        readableDatabase.rawQuery("SELECT id, model FROM bots", null).use { c ->
            while (c.moveToNext()) {
                if (c.getString(1).trim().lowercase(java.util.Locale.US) == want) ids.add(c.getLong(0))
            }
        }
        if (ids.isEmpty()) return 0
        val v = ContentValues().apply { put("model", "") }
        for (id in ids) writableDatabase.update("bots", v, "id = ?", arrayOf(id.toString()))
        return ids.size
    }

    fun setBotArchived(id: Long, archived: Boolean) {
        if (id == BotRules.ROOK_ID) return
        val v = ContentValues().apply { put("archived", if (archived) 1 else 0) }
        writableDatabase.update("bots", v, "id = ?", arrayOf(id.toString()))
    }

    private fun readSkill(c: Cursor) = Skill(c.getLong(0), c.getLong(1), c.getString(2), c.getString(3), c.getString(4), c.getLong(5), c.getLong(6))

    fun skills(botId: Long): List<Skill> {
        val out = mutableListOf<Skill>()
        readableDatabase.query("skills", arrayOf("id", "bot_id", "name", "when_to_use", "steps", "created_at", "updated_at"), "bot_id = ?", arrayOf(botId.toString()), null, null, "updated_at DESC, id DESC").use { c ->
            while (c.moveToNext()) out.add(readSkill(c))
        }
        return out
    }

    fun allSkills(): List<Skill> {
        val out = mutableListOf<Skill>()
        readableDatabase.query("skills", arrayOf("id", "bot_id", "name", "when_to_use", "steps", "created_at", "updated_at"), null, null, null, null, "updated_at DESC, id DESC").use { c ->
            while (c.moveToNext()) out.add(readSkill(c))
        }
        return out
    }

    fun addSkill(botId: Long, name: String, whenToUse: String, steps: String, at: Long): Long {
        val v = ContentValues().apply {
            put("bot_id", botId); put("name", name); put("when_to_use", whenToUse); put("steps", steps); put("created_at", at); put("updated_at", at)
        }
        return writableDatabase.insert("skills", null, v)
    }

    fun updateSkill(id: Long, name: String, whenToUse: String, steps: String, at: Long) {
        val v = ContentValues().apply { put("name", name); put("when_to_use", whenToUse); put("steps", steps); put("updated_at", at) }
        writableDatabase.update("skills", v, "id = ?", arrayOf(id.toString()))
    }

    fun deleteSkill(id: Long) {
        writableDatabase.delete("skills", "id = ?", arrayOf(id.toString()))
    }

    /** Copies a skill to another bot. A name clash on the target gets " (copy)". Returns the new id or -1. */
    fun copySkill(id: Long, toBotId: Long, at: Long): Long {
        val skill = allSkills().firstOrNull { it.id == id } ?: return -1L
        val existing = skills(toBotId)
        var name = skill.name
        var n = 1
        while (existing.any { it.name.equals(name, ignoreCase = true) }) {
            n++
            name = skill.name.take(50) + " (copy" + (if (n > 2) " $n" else "") + ")"
        }
        return addSkill(toBotId, name, skill.whenToUse, skill.steps, at)
    }

    fun threadBotIds(raw: String): List<Long> = raw.split(',').mapNotNull { it.trim().toLongOrNull() }

    fun threads(): List<GroupThread> {
        val out = mutableListOf<GroupThread>()
        readableDatabase.query("group_threads", arrayOf("id", "name", "bot_ids", "created_at", "everyone_replies", "updated_at"), null, null, null, null, "created_at DESC, id DESC").use { c ->
            while (c.moveToNext()) out.add(GroupThread(c.getLong(0), c.getString(1), threadBotIds(c.getString(2)), c.getLong(3), c.getInt(4) != 0, c.getLong(5)))
        }
        return out
    }

    fun thread(id: Long): GroupThread? {
        readableDatabase.query("group_threads", arrayOf("id", "name", "bot_ids", "created_at", "everyone_replies", "updated_at"), "id = ?", arrayOf(id.toString()), null, null, null).use { c ->
            return if (c.moveToFirst()) GroupThread(c.getLong(0), c.getString(1), threadBotIds(c.getString(2)), c.getLong(3), c.getInt(4) != 0, c.getLong(5)) else null
        }
    }

    fun addThread(name: String, botIds: List<Long>, at: Long, everyoneReplies: Boolean = false, updatedAt: Long = at): Long {
        val v = ContentValues().apply {
            put("name", name); put("bot_ids", botIds.joinToString(",")); put("created_at", at)
            put("everyone_replies", if (everyoneReplies) 1 else 0)
            put("updated_at", updatedAt)
        }
        return writableDatabase.insert("group_threads", null, v)
    }

    fun updateThread(id: Long, name: String, botIds: List<Long>, everyoneReplies: Boolean, updatedAt: Long = System.currentTimeMillis()) {
        val v = ContentValues().apply {
            put("name", name); put("bot_ids", botIds.joinToString(",")); put("everyone_replies", if (everyoneReplies) 1 else 0)
            put("updated_at", updatedAt)
        }
        writableDatabase.update("group_threads", v, "id = ?", arrayOf(id.toString()))
    }

    fun deleteThread(id: Long) {
        writableDatabase.delete("group_threads", "id = ?", arrayOf(id.toString()))
        writableDatabase.delete("group_messages", "thread_id = ?", arrayOf(id.toString()))
    }

    fun syncThreadRows(): List<GroupThread> = threads()

    fun syncThreadAdd(name: String, botIds: List<Long>, everyoneReplies: Boolean, createdAt: Long, updatedAt: Long): Long {
        val v = ContentValues().apply {
            put("name", name); put("bot_ids", botIds.joinToString(",")); put("created_at", createdAt)
            put("everyone_replies", if (everyoneReplies) 1 else 0)
            put("updated_at", updatedAt)
        }
        return writableDatabase.insert("group_threads", null, v)
    }

    fun syncThreadUpdate(id: Long, name: String, botIds: List<Long>, everyoneReplies: Boolean, updatedAt: Long): Boolean {
        val v = ContentValues().apply {
            put("name", name); put("bot_ids", botIds.joinToString(",")); put("everyone_replies", if (everyoneReplies) 1 else 0)
            put("updated_at", updatedAt)
        }
        return writableDatabase.update("group_threads", v, "id = ?", arrayOf(id.toString())) > 0
    }

    fun syncThreadDelete(id: Long) = deleteThread(id)

    fun addGroupMessage(threadId: Long, botId: Long, senderName: String, color: String, text: String, isUser: Boolean, at: Long): Long {
        val v = ContentValues().apply {
            put("thread_id", threadId); put("bot_id", botId); put("sender_name", senderName); put("color", color)
            put("text", text); put("is_user", if (isUser) 1 else 0); put("created_at", at)
        }
        return writableDatabase.insert("group_messages", null, v)
    }

    fun groupMessages(threadId: Long): List<GroupMessage> {
        val out = mutableListOf<GroupMessage>()
        readableDatabase.query("group_messages", arrayOf("id", "thread_id", "bot_id", "sender_name", "color", "text", "is_user", "created_at"), "thread_id = ?", arrayOf(threadId.toString()), null, null, "id ASC").use { c ->
            while (c.moveToNext()) out.add(GroupMessage(c.getLong(0), c.getLong(1), c.getLong(2), c.getString(3), c.getString(4), c.getString(5), c.getInt(6) != 0, c.getLong(7)))
        }
        return out
    }

    // ---------- Piece 72: saved teams, team runs and team chat ----------
    private fun teamFrom(c: Cursor): TeamRecord = TeamRecord(
        c.getLong(0), c.getString(1), threadBotIds(c.getString(2)), c.getLong(3), c.getString(4), c.getString(5), c.getLong(6), c.getLong(7)
    )

    fun teams(): List<TeamRecord> {
        val out = mutableListOf<TeamRecord>()
        readableDatabase.query("teams", arrayOf("id", "name", "bot_ids", "lead_id", "rules_json", "handoff", "created_at", "updated_at"), null, null, null, null, "updated_at DESC, id DESC").use { c ->
            while (c.moveToNext()) out.add(teamFrom(c))
        }
        return out
    }

    fun team(id: Long): TeamRecord? {
        readableDatabase.query("teams", arrayOf("id", "name", "bot_ids", "lead_id", "rules_json", "handoff", "created_at", "updated_at"), "id = ?", arrayOf(id.toString()), null, null, null).use { c ->
            return if (c.moveToFirst()) teamFrom(c) else null
        }
    }

    fun addTeam(name: String, botIds: List<Long>, leadId: Long, rulesJson: String, handoff: String, at: Long): Long {
        val v = ContentValues().apply {
            put("name", name); put("bot_ids", botIds.distinct().joinToString(",")); put("lead_id", leadId)
            put("rules_json", rulesJson); put("handoff", handoff); put("created_at", at); put("updated_at", at)
        }
        return writableDatabase.insert("teams", null, v)
    }

    fun updateTeam(id: Long, name: String, botIds: List<Long>, leadId: Long, rulesJson: String, handoff: String, updatedAt: Long = System.currentTimeMillis()): Boolean {
        val v = ContentValues().apply {
            put("name", name); put("bot_ids", botIds.distinct().joinToString(",")); put("lead_id", leadId)
            put("rules_json", rulesJson); put("handoff", handoff); put("updated_at", updatedAt)
        }
        return writableDatabase.update("teams", v, "id = ?", arrayOf(id.toString())) > 0
    }

    /** Deletes the team, its chat and its run history only. Bots are never touched. */
    fun deleteTeam(id: Long) {
        writableDatabase.delete("teams", "id = ?", arrayOf(id.toString()))
        writableDatabase.delete("team_runs", "team_id = ?", arrayOf(id.toString()))
        writableDatabase.delete("team_messages", "team_id = ?", arrayOf(id.toString()))
    }

    fun addTeamRun(run: TeamRunRow): Long {
        val v = ContentValues().apply {
            put("team_id", run.teamId); put("goal", run.goal); put("result", run.result); put("table_json", run.tableJson)
            put("tokens", run.tokens); put("cost", run.cost); put("status", run.status)
            put("started_at", run.startedAt); put("finished_at", run.finishedAt)
        }
        val id = writableDatabase.insert("team_runs", null, v)
        // Keep the last 20 runs per team so history stays small.
        writableDatabase.execSQL("DELETE FROM team_runs WHERE team_id = ? AND id NOT IN (SELECT id FROM team_runs WHERE team_id = ? ORDER BY id DESC LIMIT 20)", arrayOf(run.teamId.toString(), run.teamId.toString()))
        return id
    }

    fun teamRuns(teamId: Long, limit: Int = 5): List<TeamRunRow> {
        val out = mutableListOf<TeamRunRow>()
        readableDatabase.query("team_runs", arrayOf("id", "team_id", "goal", "result", "table_json", "tokens", "cost", "status", "started_at", "finished_at"), "team_id = ?", arrayOf(teamId.toString()), null, null, "id DESC", limit.toString()).use { c ->
            while (c.moveToNext()) out.add(TeamRunRow(c.getLong(0), c.getLong(1), c.getString(2), c.getString(3), c.getString(4), c.getString(5), c.getString(6), c.getString(7), c.getLong(8), c.getLong(9)))
        }
        return out
    }

    fun addTeamMessage(teamId: Long, botId: Long, senderName: String, color: String, text: String, isUser: Boolean, at: Long): Long {
        val v = ContentValues().apply {
            put("team_id", teamId); put("bot_id", botId); put("sender_name", senderName); put("color", color)
            put("text", text); put("is_user", if (isUser) 1 else 0); put("created_at", at)
        }
        val id = writableDatabase.insert("team_messages", null, v)
        writableDatabase.execSQL("DELETE FROM team_messages WHERE team_id = ? AND id NOT IN (SELECT id FROM team_messages WHERE team_id = ? ORDER BY id DESC LIMIT 200)", arrayOf(teamId.toString(), teamId.toString()))
        return id
    }

    fun teamMessages(teamId: Long): List<TeamMessageRow> {
        val out = mutableListOf<TeamMessageRow>()
        readableDatabase.query("team_messages", arrayOf("id", "team_id", "bot_id", "sender_name", "color", "text", "is_user", "created_at"), "team_id = ?", arrayOf(teamId.toString()), null, null, "id ASC").use { c ->
            while (c.moveToNext()) out.add(TeamMessageRow(c.getLong(0), c.getLong(1), c.getLong(2), c.getString(3), c.getString(4), c.getString(5), c.getInt(6) != 0, c.getLong(7)))
        }
        return out
    }

    /** Records which bot made or owns a file, so the Library can filter by bot. */
    fun recordFile(name: String, botId: Long, at: Long) {
        val v = ContentValues().apply { put("name", name); put("bot_id", botId); put("created_at", at) }
        writableDatabase.insertWithOnConflict("file_meta", null, v, SQLiteDatabase.CONFLICT_REPLACE)
        if (name.isNotBlank()) addLibrary(botId, LibraryRules.libraryKindOf(name), name, name, "", at)
    }

    fun botMessages(limit: Int = 1000): List<SearchRow> {
        val out = mutableListOf<SearchRow>()
        readableDatabase.rawQuery(
            "SELECT m.id, m.bot_id, COALESCE(b.name, 'Rook'), m.content, m.created_at FROM bot_messages m LEFT JOIN bots b ON b.id = m.bot_id ORDER BY m.id DESC LIMIT ?",
            arrayOf(limit.toString())
        ).use { c ->
            while (c.moveToNext()) out.add(SearchRow(c.getLong(0), c.getLong(1), c.getString(2), c.getString(3), c.getLong(4)))
        }
        return out
    }

    fun groupSearchRows(limit: Int = 1000): List<SearchRow> {
        val out = mutableListOf<SearchRow>()
        readableDatabase.rawQuery(
            "SELECT g.id, g.bot_id, CASE WHEN g.is_user = 1 THEN 'You' ELSE g.sender_name END, g.text, g.created_at FROM group_messages g ORDER BY g.id DESC LIMIT ?",
            arrayOf(limit.toString())
        ).use { c ->
            while (c.moveToNext()) out.add(SearchRow(c.getLong(0), c.getLong(1), c.getString(2), c.getString(3), c.getLong(4)))
        }
        return out
    }

    fun fileMeta(): Map<String, Pair<Long, Long>> {
        val out = HashMap<String, Pair<Long, Long>>()
        readableDatabase.query("file_meta", arrayOf("name", "bot_id", "created_at"), null, null, null, null, null).use { c ->
            while (c.moveToNext()) out[c.getString(0)] = c.getLong(1) to c.getLong(2)
        }
        return out
    }

    fun allAutomationRuns(limit: Int = 100): List<Pair<AutomationRun, String>> {
        val out = mutableListOf<Pair<AutomationRun, String>>()
        readableDatabase.rawQuery(
            "SELECT r.id, r.task_id, r.started_at, r.finished_at, r.status, r.snapshot, r.result, r.steps, COALESCE(t.title, 'Deleted task') FROM automation_runs r LEFT JOIN automation_tasks t ON t.id = r.task_id ORDER BY r.started_at DESC, r.id DESC LIMIT ?",
            arrayOf(limit.toString())
        ).use { c ->
            while (c.moveToNext()) {
                val run = AutomationRun(c.getLong(0), c.getLong(1), c.getLong(2), c.getLong(3), c.getString(4), c.getString(5), c.getString(6), c.getString(7))
                out.add(run to c.getString(8))
            }
        }
        return out
    }

    fun allJobResults(limit: Int = 200): List<JobResult> {
        val out = mutableListOf<JobResult>()
        readableDatabase.query("job_results", arrayOf("id", "job_id", "job_text", "result_text", "created_at", "delivered", "notified"), null, null, null, null, "created_at DESC, id DESC", limit.toString()).use { c ->
            while (c.moveToNext()) out.add(JobResult(c.getLong(0), c.getLong(1), c.getString(2), c.getString(3), c.getLong(4), c.getInt(5) != 0, c.getInt(6) != 0))
        }
        return out
    }

    private fun createTimers(db: SQLiteDatabase) {
        db.execSQL("CREATE TABLE IF NOT EXISTS timers (id INTEGER PRIMARY KEY AUTOINCREMENT, text TEXT NOT NULL, when_text TEXT NOT NULL, kind TEXT NOT NULL, interval_minutes INTEGER NOT NULL DEFAULT 0, at_hour INTEGER NOT NULL DEFAULT 0, at_minute INTEGER NOT NULL DEFAULT 0, day_of_week INTEGER NOT NULL DEFAULT 0, fire_at INTEGER NOT NULL DEFAULT 0, next_fire_at INTEGER NOT NULL DEFAULT 0, enabled INTEGER NOT NULL DEFAULT 1, created_at INTEGER NOT NULL DEFAULT 0, last_fired_at INTEGER NOT NULL DEFAULT 0)")
    }

    // ---------- TimerStore ----------

    private fun timerFrom(c: Cursor) = TimerItem(
        c.getLong(0), c.getString(1), c.getString(2), c.getString(3), c.getLong(4), c.getInt(5), c.getInt(6),
        c.getInt(7), c.getLong(8), c.getLong(9), c.getInt(10) != 0, c.getLong(11), c.getLong(12)
    )

    private val timerCols = arrayOf("id", "text", "when_text", "kind", "interval_minutes", "at_hour", "at_minute", "day_of_week", "fire_at", "next_fire_at", "enabled", "created_at", "last_fired_at")

    override fun timers(): List<TimerItem> {
        val out = mutableListOf<TimerItem>()
        readableDatabase.query("timers", timerCols, null, null, null, null, "next_fire_at ASC, id ASC").use { c ->
            while (c.moveToNext()) out.add(timerFrom(c))
        }
        return out
    }

    override fun timer(id: Long): TimerItem? {
        readableDatabase.query("timers", timerCols, "id = ?", arrayOf(id.toString()), null, null, null, "1").use { c ->
            if (c.moveToNext()) return timerFrom(c)
        }
        return null
    }

    override fun addTimer(t: TimerItem): Long {
        val v = ContentValues().apply {
            put("text", t.text); put("when_text", t.whenText); put("kind", t.kind)
            put("interval_minutes", t.intervalMinutes); put("at_hour", t.hour); put("at_minute", t.minute)
            put("day_of_week", t.dayOfWeek); put("fire_at", t.fireAt); put("next_fire_at", t.nextFireAt)
            put("enabled", if (t.enabled) 1 else 0); put("created_at", t.createdAt); put("last_fired_at", t.lastFiredAt)
        }
        return writableDatabase.insert("timers", null, v)
    }

    override fun updateTimer(t: TimerItem) {
        val v = ContentValues().apply {
            put("text", t.text); put("when_text", t.whenText); put("kind", t.kind)
            put("interval_minutes", t.intervalMinutes); put("at_hour", t.hour); put("at_minute", t.minute)
            put("day_of_week", t.dayOfWeek); put("fire_at", t.fireAt); put("next_fire_at", t.nextFireAt)
            put("enabled", if (t.enabled) 1 else 0); put("last_fired_at", t.lastFiredAt)
        }
        writableDatabase.update("timers", v, "id = ?", arrayOf(t.id.toString()))
    }

    override fun setTimerEnabled(id: Long, enabled: Boolean) {
        writableDatabase.update("timers", ContentValues().apply { put("enabled", if (enabled) 1 else 0) }, "id = ?", arrayOf(id.toString()))
    }

    override fun updateTimerNext(id: Long, nextFireAt: Long) {
        writableDatabase.update("timers", ContentValues().apply { put("next_fire_at", nextFireAt) }, "id = ?", arrayOf(id.toString()))
    }

    override fun markTimerFired(id: Long, at: Long) {
        writableDatabase.update("timers", ContentValues().apply { put("last_fired_at", at) }, "id = ?", arrayOf(id.toString()))
    }

    override fun deleteTimer(id: Long) {
        writableDatabase.delete("timers", "id = ?", arrayOf(id.toString()))
    }

    private fun createRoutineTables(db: SQLiteDatabase) {
        db.execSQL("CREATE TABLE IF NOT EXISTS routines (id INTEGER PRIMARY KEY AUTOINCREMENT, name TEXT NOT NULL, what TEXT NOT NULL, trigger TEXT NOT NULL, every_minutes INTEGER NOT NULL DEFAULT 0, at_hour INTEGER NOT NULL DEFAULT 9, at_minute INTEGER NOT NULL DEFAULT 0, bot_id INTEGER NOT NULL DEFAULT 1, enabled INTEGER NOT NULL DEFAULT 1, filter TEXT NOT NULL DEFAULT '', watch_url TEXT NOT NULL DEFAULT '', watch_needle TEXT NOT NULL DEFAULT '', next_run_at INTEGER NOT NULL DEFAULT 0, last_snapshot TEXT NOT NULL DEFAULT '', last_trigger_at INTEGER NOT NULL DEFAULT 0, created_at INTEGER NOT NULL DEFAULT 0)")
        db.execSQL("CREATE TABLE IF NOT EXISTS routine_runs (id INTEGER PRIMARY KEY AUTOINCREMENT, routine_id INTEGER NOT NULL, routine_name TEXT NOT NULL, bot_id INTEGER NOT NULL DEFAULT 1, scheduled_at INTEGER NOT NULL DEFAULT 0, ran_at INTEGER NOT NULL, late INTEGER NOT NULL DEFAULT 0, trigger_note TEXT NOT NULL DEFAULT '', result TEXT NOT NULL DEFAULT '', shown INTEGER NOT NULL DEFAULT 0)")
        db.execSQL("CREATE TABLE IF NOT EXISTS suggestions (id INTEGER PRIMARY KEY AUTOINCREMENT, text TEXT NOT NULL, kind TEXT NOT NULL, payload TEXT NOT NULL DEFAULT '', status TEXT NOT NULL DEFAULT 'pending', created_at INTEGER NOT NULL)")
        db.execSQL("CREATE TABLE IF NOT EXISTS file_opens (id INTEGER PRIMARY KEY AUTOINCREMENT, name TEXT NOT NULL, opened_at INTEGER NOT NULL)")
    }

    private fun createApprovalsTable(db: SQLiteDatabase) {
        db.execSQL("CREATE TABLE IF NOT EXISTS approvals (id INTEGER PRIMARY KEY AUTOINCREMENT, what TEXT NOT NULL, target TEXT NOT NULL, payload TEXT NOT NULL, status TEXT NOT NULL DEFAULT 'waiting', made INTEGER NOT NULL, decided INTEGER NOT NULL DEFAULT 0, bot_id INTEGER NOT NULL DEFAULT 1, bot_name TEXT NOT NULL DEFAULT 'Rook', chat TEXT NOT NULL DEFAULT 'Chat', risk TEXT NOT NULL DEFAULT 'medium', snooze_until INTEGER NOT NULL DEFAULT 0)")
        createApprovalHistoryTable(db)
    }

    private fun createApprovalHistoryTable(db: SQLiteDatabase) {
        db.execSQL("CREATE TABLE IF NOT EXISTS approval_history (id INTEGER PRIMARY KEY AUTOINCREMENT, approval_id INTEGER NOT NULL, what TEXT NOT NULL, target TEXT NOT NULL DEFAULT '', bot_id INTEGER NOT NULL DEFAULT 1, bot_name TEXT NOT NULL DEFAULT 'Rook', chat TEXT NOT NULL DEFAULT 'Chat', risk TEXT NOT NULL DEFAULT 'medium', action TEXT NOT NULL, at INTEGER NOT NULL, snooze_until INTEGER NOT NULL DEFAULT 0, source TEXT NOT NULL DEFAULT '')")
    }

    private fun approvalFrom(c: Cursor) = ApprovalRecord(
        id = c.getLong(c.getColumnIndexOrThrow("id")), what = c.getString(c.getColumnIndexOrThrow("what")),
        target = c.getString(c.getColumnIndexOrThrow("target")), payload = c.getString(c.getColumnIndexOrThrow("payload")),
        status = c.getString(c.getColumnIndexOrThrow("status")), made = c.getLong(c.getColumnIndexOrThrow("made")),
        decided = c.getLong(c.getColumnIndexOrThrow("decided")), botId = c.getLong(c.getColumnIndexOrThrow("bot_id")),
        botName = c.getString(c.getColumnIndexOrThrow("bot_name")), chat = c.getString(c.getColumnIndexOrThrow("chat")),
        risk = c.getString(c.getColumnIndexOrThrow("risk")), snoozeUntil = c.getLong(c.getColumnIndexOrThrow("snooze_until"))
    )

    override fun addApproval(what: String, target: String, payload: String, made: Long): Long =
        addApprovalFull(what, target, payload, made, 1L, "Rook", "Chat", "medium")

    override fun addApprovalFull(what: String, target: String, payload: String, made: Long, botId: Long, botName: String, chat: String, risk: String): Long {
        val v = ContentValues().apply {
            put("what", what)
            put("target", target)
            put("payload", payload)
            put("status", "waiting")
            put("made", made)
            put("decided", 0L)
            put("bot_id", botId)
            put("bot_name", botName)
            put("chat", chat)
            put("risk", risk)
            put("snooze_until", 0L)
        }
        return writableDatabase.insert("approvals", null, v)
    }

    override fun setApprovalStatus(id: Long, status: String, decided: Long) {
        val v = ContentValues().apply {
            put("status", status)
            put("decided", decided)
            if (status != "snoozed") put("snooze_until", 0L)
        }
        writableDatabase.update("approvals", v, "id = ?", arrayOf(id.toString()))
    }

    override fun setApprovalSnooze(id: Long, until: Long, decided: Long) {
        val v = ContentValues().apply {
            put("status", "snoozed")
            put("decided", decided)
            put("snooze_until", until)
        }
        writableDatabase.update("approvals", v, "id = ?", arrayOf(id.toString()))
    }

    override fun waitingApprovals(): List<ApprovalRecord> = waitingApprovalsAt(System.currentTimeMillis())

    override fun waitingApprovalsAt(now: Long): List<ApprovalRecord> {
        // Snoozed rows come back to the waiting list when their time has passed.
        val due = ContentValues().apply {
            put("status", "waiting")
            put("decided", 0L)
            put("snooze_until", 0L)
        }
        writableDatabase.update("approvals", due, "status = ? AND snooze_until > 0 AND snooze_until <= ?", arrayOf("snoozed", now.toString()))
        val out = mutableListOf<ApprovalRecord>()
        readableDatabase.query("approvals", null, "status = ?", arrayOf("waiting"), null, null, "id ASC").use { c ->
            while (c.moveToNext()) out.add(approvalFrom(c))
        }
        return out
    }

    override fun approvals(): List<ApprovalRecord> {
        val out = mutableListOf<ApprovalRecord>()
        readableDatabase.query("approvals", null, null, null, null, null, "id DESC").use { c ->
            while (c.moveToNext()) out.add(approvalFrom(c))
        }
        return out
    }

    private fun historyFrom(c: Cursor) = ApprovalHistoryEntry(
        id = c.getLong(c.getColumnIndexOrThrow("id")), approvalId = c.getLong(c.getColumnIndexOrThrow("approval_id")),
        what = c.getString(c.getColumnIndexOrThrow("what")), target = c.getString(c.getColumnIndexOrThrow("target")),
        botId = c.getLong(c.getColumnIndexOrThrow("bot_id")), botName = c.getString(c.getColumnIndexOrThrow("bot_name")),
        chat = c.getString(c.getColumnIndexOrThrow("chat")), risk = c.getString(c.getColumnIndexOrThrow("risk")),
        action = c.getString(c.getColumnIndexOrThrow("action")), at = c.getLong(c.getColumnIndexOrThrow("at")),
        snoozeUntil = c.getLong(c.getColumnIndexOrThrow("snooze_until")),
        source = c.getString(c.getColumnIndexOrThrow("source"))
    )

    override fun approvalHistory(): List<ApprovalHistoryEntry> {
        val out = mutableListOf<ApprovalHistoryEntry>()
        readableDatabase.query("approval_history", null, null, null, null, null, "at DESC, id DESC").use { c ->
            while (c.moveToNext()) out.add(historyFrom(c))
        }
        return out
    }

    override fun addApprovalHistory(entry: ApprovalHistoryEntry): Long {
        val v = ContentValues().apply {
            put("approval_id", entry.approvalId); put("what", entry.what); put("target", entry.target)
            put("bot_id", entry.botId); put("bot_name", entry.botName); put("chat", entry.chat); put("risk", entry.risk)
            put("action", entry.action); put("at", entry.at); put("snooze_until", entry.snoozeUntil); put("source", entry.source)
        }
        return writableDatabase.insert("approval_history", null, v)
    }

    // ---------- Piece 47 sync helpers (approvals travel in the existing rules kind) ----------

    fun syncApprovalRows(): List<ApprovalRecord> = approvals()
    fun syncApprovalHistoryRows(): List<ApprovalHistoryEntry> = approvalHistory()

    fun syncApprovalUpsert(rec: ApprovalRecord): Long {
        val existing = approvals().firstOrNull { it.id == rec.id }
        val v = ContentValues().apply {
            put("what", rec.what); put("target", rec.target); put("payload", rec.payload)
            put("status", rec.status); put("made", rec.made); put("decided", rec.decided)
            put("bot_id", rec.botId); put("bot_name", rec.botName); put("chat", rec.chat)
            put("risk", rec.risk); put("snooze_until", rec.snoozeUntil)
        }
        if (existing != null) {
            writableDatabase.update("approvals", v, "id = ?", arrayOf(rec.id.toString()))
            return rec.id
        }
        if (rec.id > 0L) v.put("id", rec.id)
        return writableDatabase.insert("approvals", null, v)
    }

    fun syncApprovalDelete(id: Long) {
        writableDatabase.delete("approvals", "id = ?", arrayOf(id.toString()))
    }

    fun syncApprovalHistoryUpsert(entry: ApprovalHistoryEntry): Long {
        val existing = approvalHistory().firstOrNull { it.approvalId == entry.approvalId && it.action == entry.action && it.at == entry.at }
        if (existing != null) return existing.id
        return addApprovalHistory(entry)
    }

    private fun routineFrom(c: Cursor) = Routine(
        id = c.getLong(0), name = c.getString(1), what = c.getString(2), trigger = c.getString(3),
        everyMinutes = c.getLong(4), atHour = c.getInt(5), atMinute = c.getInt(6), botId = c.getLong(7),
        enabled = c.getInt(8) != 0, filter = c.getString(9), watchUrl = c.getString(10), watchNeedle = c.getString(11),
        nextRunAt = c.getLong(12), lastSnapshot = c.getString(13), lastTriggerAt = c.getLong(14), createdAt = c.getLong(15)
    )

    override fun routines(): List<Routine> {
        val out = mutableListOf<Routine>()
        readableDatabase.query("routines", null, null, null, null, null, "id ASC").use { c ->
            while (c.moveToNext()) out.add(routineFrom(c))
        }
        return out
    }

    override fun routine(id: Long): Routine? {
        readableDatabase.query("routines", null, "id = ?", arrayOf(id.toString()), null, null, null).use { c ->
            if (c.moveToFirst()) return routineFrom(c)
        }
        return null
    }

    override fun addRoutine(r: Routine): Long {
        val v = routineValues(r)
        v.put("created_at", if (r.createdAt > 0) r.createdAt else System.currentTimeMillis())
        return writableDatabase.insert("routines", null, v)
    }

    override fun updateRoutine(r: Routine) {
        writableDatabase.update("routines", routineValues(r), "id = ?", arrayOf(r.id.toString()))
    }

    private fun routineValues(r: Routine) = ContentValues().apply {
        put("name", r.name); put("what", r.what); put("trigger", r.trigger)
        put("every_minutes", r.everyMinutes); put("at_hour", r.atHour); put("at_minute", r.atMinute)
        put("bot_id", r.botId); put("enabled", if (r.enabled) 1 else 0)
        put("filter", r.filter); put("watch_url", r.watchUrl); put("watch_needle", r.watchNeedle)
        put("next_run_at", r.nextRunAt); put("last_snapshot", r.lastSnapshot); put("last_trigger_at", r.lastTriggerAt)
        put("created_at", r.createdAt)
    }

    override fun deleteRoutine(id: Long) {
        writableDatabase.delete("routines", "id = ?", arrayOf(id.toString()))
        writableDatabase.delete("routine_runs", "routine_id = ?", arrayOf(id.toString()))
    }

    override fun setRoutineEnabled(id: Long, enabled: Boolean) {
        writableDatabase.update("routines", ContentValues().apply { put("enabled", if (enabled) 1 else 0) }, "id = ?", arrayOf(id.toString()))
    }

    override fun updateRoutineNext(id: Long, nextRunAt: Long) {
        writableDatabase.update("routines", ContentValues().apply { put("next_run_at", nextRunAt) }, "id = ?", arrayOf(id.toString()))
    }

    override fun setRoutineSnapshot(id: Long, snapshot: String) {
        writableDatabase.update("routines", ContentValues().apply { put("last_snapshot", snapshot) }, "id = ?", arrayOf(id.toString()))
    }

    override fun setRoutineTriggerAt(id: Long, at: Long) {
        writableDatabase.update("routines", ContentValues().apply { put("last_trigger_at", at) }, "id = ?", arrayOf(id.toString()))
    }

    private fun runFrom(c: Cursor) = RoutineRun(
        c.getLong(0), c.getLong(1), c.getString(2), c.getLong(3), c.getLong(4), c.getLong(5),
        c.getInt(6) != 0, c.getString(7), c.getString(8), c.getInt(9) != 0
    )

    override fun addRoutineRun(run: RoutineRun): Long {
        val v = ContentValues().apply {
            put("routine_id", run.routineId); put("routine_name", run.routineName); put("bot_id", run.botId)
            put("scheduled_at", run.scheduledAt); put("ran_at", run.ranAt); put("late", if (run.late) 1 else 0)
            put("trigger_note", run.triggerNote); put("result", run.result); put("shown", if (run.shown) 1 else 0)
        }
        return writableDatabase.insert("routine_runs", null, v)
    }

    override fun routineRuns(limit: Int): List<RoutineRun> {
        val out = mutableListOf<RoutineRun>()
        readableDatabase.query("routine_runs", null, null, null, null, null, "ran_at DESC, id DESC", limit.toString()).use { c ->
            while (c.moveToNext()) out.add(runFrom(c))
        }
        return out
    }

    override fun routineRunsFor(routineId: Long, limit: Int): List<RoutineRun> {
        val out = mutableListOf<RoutineRun>()
        readableDatabase.query("routine_runs", null, "routine_id = ?", arrayOf(routineId.toString()), null, null, "ran_at DESC, id DESC", limit.toString()).use { c ->
            while (c.moveToNext()) out.add(runFrom(c))
        }
        return out
    }

    override fun unshownRoutineRuns(): List<RoutineRun> {
        val out = mutableListOf<RoutineRun>()
        readableDatabase.query("routine_runs", null, "shown = 0", null, null, null, "ran_at ASC, id ASC", "50").use { c ->
            while (c.moveToNext()) out.add(runFrom(c))
        }
        return out
    }

    override fun markRoutineRunShown(id: Long) {
        writableDatabase.update("routine_runs", ContentValues().apply { put("shown", 1) }, "id = ?", arrayOf(id.toString()))
    }

    override fun markRoutineRunsShownForBot(botId: Long) {
        writableDatabase.update("routine_runs", ContentValues().apply { put("shown", 1) }, "bot_id = ? AND shown = 0", arrayOf(botId.toString()))
    }

    private fun suggestionFrom(c: Cursor) = Suggestion(c.getLong(0), c.getString(1), c.getString(2), c.getString(3), c.getString(4), c.getLong(5))

    override fun suggestions(): List<Suggestion> {
        val out = mutableListOf<Suggestion>()
        readableDatabase.query("suggestions", null, null, null, null, null, "id DESC", "100").use { c ->
            while (c.moveToNext()) out.add(suggestionFrom(c))
        }
        return out
    }

    override fun addSuggestion(s: Suggestion): Long {
        val v = ContentValues().apply {
            put("text", s.text); put("kind", s.kind); put("payload", s.payload); put("status", s.status); put("created_at", s.createdAt)
        }
        return writableDatabase.insert("suggestions", null, v)
    }

    override fun setSuggestionStatus(id: Long, status: String) {
        writableDatabase.update("suggestions", ContentValues().apply { put("status", status) }, "id = ?", arrayOf(id.toString()))
    }

    override fun suggestionMadeSince(since: Long): Boolean {
        readableDatabase.rawQuery("SELECT COUNT(*) FROM suggestions WHERE created_at >= ?", arrayOf(since.toString())).use { c ->
            if (c.moveToFirst()) return c.getInt(0) > 0
        }
        return false
    }

    override fun recentUserTexts(botId: Long, limit: Int): List<String> {
        val out = mutableListOf<String>()
        readableDatabase.query("bot_messages", arrayOf("content"), "bot_id = ? AND role = 'user'", arrayOf(botId.toString()), null, null, "id DESC", limit.toString()).use { c ->
            while (c.moveToNext()) out.add(c.getString(0))
        }
        out.reverse()
        return out
    }

    override fun openTasksForBot(botId: Long): List<TaskItem> = openTasksFor(botId).filter { TaskStatus.isOpen(it.status) }

    override fun recordFileOpen(name: String, at: Long) {
        writableDatabase.insert("file_opens", null, ContentValues().apply { put("name", name); put("opened_at", at) })
    }

    override fun fileOpenCount(name: String, since: Long): Int {
        readableDatabase.rawQuery("SELECT COUNT(*) FROM file_opens WHERE name = ? AND opened_at >= ?", arrayOf(name, since.toString())).use { c ->
            if (c.moveToFirst()) return c.getInt(0)
        }
        return 0
    }

    fun fileNamesOpenedSince(since: Long): List<String> {
        val out = mutableListOf<String>()
        readableDatabase.rawQuery("SELECT DISTINCT name FROM file_opens WHERE opened_at >= ?", arrayOf(since.toString())).use { c ->
            while (c.moveToNext()) out.add(c.getString(0))
        }
        return out
    }

    override fun botName(id: Long): String = bot(id)?.name ?: "Rook"

    override fun addBotMessage(botId: Long, role: String, content: String, at: Long) = addMessageFor(botId, role, content, at)

    override fun recentMessagesForBot(botId: Long, limit: Int): List<ChatMessage> = recentMessagesFor(botId, limit)

    // ---------- Sync mirror helpers (v1.11.0): raw rows for the shared store ----------

    fun syncFactRows(): List<SyncFactRow> {
        val out = mutableListOf<SyncFactRow>()
        readableDatabase.rawQuery("SELECT id, bot_id, text, source, learned_at FROM facts ORDER BY id ASC", null).use { c ->
            while (c.moveToNext()) out.add(SyncFactRow(c.getLong(0), c.getLong(1), c.getString(2), c.getString(3), c.getLong(4)))
        }
        return out
    }

    fun syncFactUpdate(id: Long, botId: Long, text: String, source: String, at: Long): Boolean {
        val v = ContentValues().apply { put("bot_id", botId); put("text", text); put("source", source); put("learned_at", at) }
        return writableDatabase.update("facts", v, "id = ?", arrayOf(id.toString())) > 0
    }

    fun syncFactDelete(id: Long) { deleteFact(id) }

    fun syncTaskRows(): List<SyncTaskRow> {
        val out = mutableListOf<SyncTaskRow>()
        readableDatabase.rawQuery("SELECT id, bot_id, text, status, done, updated_at FROM tasks ORDER BY id ASC", null).use { c ->
            while (c.moveToNext()) out.add(SyncTaskRow(c.getLong(0), c.getLong(1), c.getString(2), c.getString(3), c.getString(4), c.getLong(5)))
        }
        return out
    }

    fun syncTaskAdd(botId: Long, text: String, status: String, done: String, at: Long): Long {
        val v = ContentValues().apply {
            put("bot_id", botId); put("text", text); put("status", status); put("done", done); put("updated_at", at)
        }
        return writableDatabase.insert("tasks", null, v)
    }

    fun syncTaskUpdate(id: Long, botId: Long, text: String, status: String, done: String, at: Long): Boolean {
        val v = ContentValues().apply { put("bot_id", botId); put("text", text); put("status", status); put("done", done); put("updated_at", at) }
        return writableDatabase.update("tasks", v, "id = ?", arrayOf(id.toString())) > 0
    }

    fun syncTaskDelete(id: Long) { writableDatabase.delete("tasks", "id = ?", arrayOf(id.toString())) }

    fun syncMessageRows(): List<SyncMessageRow> {
        val out = mutableListOf<SyncMessageRow>()
        readableDatabase.rawQuery("SELECT id, bot_id, role, content, created_at FROM bot_messages ORDER BY id ASC", null).use { c ->
            while (c.moveToNext()) out.add(SyncMessageRow(c.getLong(0), c.getLong(1), c.getString(2), c.getString(3), c.getLong(4)))
        }
        return out
    }

    fun syncMessageAdd(botId: Long, role: String, content: String, at: Long): Long {
        val v = ContentValues().apply {
            put("bot_id", botId); put("role", role); put("content", content); put("created_at", at)
        }
        return writableDatabase.insert("bot_messages", null, v)
    }

    fun syncMessageExists(id: Long): Boolean {
        readableDatabase.rawQuery("SELECT 1 FROM bot_messages WHERE id = ? LIMIT 1", arrayOf(id.toString())).use { c ->
            return c.moveToFirst()
        }
    }

    fun syncMessageDelete(id: Long) { writableDatabase.delete("bot_messages", "id = ?", arrayOf(id.toString())) }

    fun syncBotRows(): List<SyncBotRow> {
        val out = mutableListOf<SyncBotRow>()
        readableDatabase.rawQuery("SELECT id, name, job, color, archived, created_at, notify, model, deny_apps, deny_vault, deny_tools, instructions, paused, auto_review, follow_up_auto_send, peer_open, always_allow, allowed_models, allowed_providers FROM bots ORDER BY id ASC", null).use { c ->
            while (c.moveToNext()) out.add(SyncBotRow(c.getLong(0), c.getString(1), c.getString(2), c.getString(3), c.getInt(4) != 0, c.getLong(5), c.getInt(6) != 0, c.getString(7), c.getString(8), c.getString(9), c.getString(10), c.getString(11), c.getInt(12) != 0, AutoReviewRules.normalizeMode(c.getString(13)), c.getInt(14) != 0, c.getInt(15) != 0, c.getString(16), c.getString(17), c.getString(18)))
        }
        if (out.isEmpty()) {
            createBotTables(writableDatabase)
            return syncBotRows()
        }
        return out
    }

    fun syncBotAdd(name: String, job: String, color: String, archived: Boolean, at: Long, notify: Boolean = true, model: String = "", denyApps: String = "", denyVault: String = "", denyTools: String = "", instructions: String = "", paused: Boolean = false, autoReview: String = AutoReviewRules.MODE_OFF, followUpAutoSend: Boolean = false, peerOpen: Boolean = true, alwaysAllow: String = "", allowedModels: String = "", allowedProviders: String = ""): Long {
        val v = ContentValues().apply {
            put("name", name); put("job", job); put("color", color); put("archived", if (archived) 1 else 0); put("created_at", at); put("notify", if (notify) 1 else 0); put("model", model.trim())
            put("deny_apps", BotPermissions.encodeDeny(BotPermissions.parseDeny(denyApps)))
            put("deny_vault", BotPermissions.encodeDeny(BotPermissions.parseDeny(denyVault)))
            put("deny_tools", BotPermissions.encodeDeny(BotPermissions.parseDeny(denyTools)))
            put("instructions", instructions.trim()); put("paused", if (paused) 1 else 0); put("auto_review", AutoReviewRules.normalizeMode(autoReview)); put("follow_up_auto_send", if (followUpAutoSend) 1 else 0); put("peer_open", if (peerOpen) 1 else 0); put("always_allow", AlwaysAllowRules.encode(AlwaysAllowRules.parse(alwaysAllow)))
            put("allowed_models", normalizeAllowlistRaw(allowedModels)); put("allowed_providers", normalizeAllowlistRaw(allowedProviders))
        }
        return writableDatabase.insert("bots", null, v)
    }

    fun syncBotUpdate(id: Long, name: String, job: String, color: String, archived: Boolean, notify: Boolean = true, model: String = "", denyApps: String = "", denyVault: String = "", denyTools: String = "", instructions: String = "", paused: Boolean = false, autoReview: String = AutoReviewRules.MODE_OFF, followUpAutoSend: Boolean = false, peerOpen: Boolean = true, alwaysAllow: String? = null, allowedModels: String? = null, allowedProviders: String? = null): Boolean {
        val v = ContentValues().apply {
            put("name", name); put("job", job); put("color", color); put("archived", if (archived) 1 else 0); put("notify", if (notify) 1 else 0); put("model", model.trim())
            put("deny_apps", BotPermissions.encodeDeny(BotPermissions.parseDeny(denyApps)))
            put("deny_vault", BotPermissions.encodeDeny(BotPermissions.parseDeny(denyVault)))
            put("deny_tools", BotPermissions.encodeDeny(BotPermissions.parseDeny(denyTools)))
            put("instructions", instructions.trim()); put("paused", if (paused) 1 else 0); put("auto_review", AutoReviewRules.normalizeMode(autoReview)); put("follow_up_auto_send", if (followUpAutoSend) 1 else 0); put("peer_open", if (peerOpen) 1 else 0)
            if (alwaysAllow != null) put("always_allow", AlwaysAllowRules.encode(AlwaysAllowRules.parse(alwaysAllow)))
            if (allowedModels != null) put("allowed_models", normalizeAllowlistRaw(allowedModels))
            if (allowedProviders != null) put("allowed_providers", normalizeAllowlistRaw(allowedProviders))
        }
        return writableDatabase.update("bots", v, "id = ?", arrayOf(id.toString())) > 0
    }

    fun syncBotDelete(id: Long) {
        if (id == BotRules.ROOK_ID) return
        writableDatabase.delete("bots", "id = ?", arrayOf(id.toString()))
    }

    fun syncSkillRows(): List<SyncSkillRow> {
        val out = mutableListOf<SyncSkillRow>()
        readableDatabase.rawQuery("SELECT id, bot_id, name, when_to_use, steps, created_at, updated_at FROM skills ORDER BY id ASC", null).use { c ->
            while (c.moveToNext()) out.add(SyncSkillRow(c.getLong(0), c.getLong(1), c.getString(2), c.getString(3), c.getString(4), c.getLong(5), c.getLong(6)))
        }
        return out
    }

    fun syncSkillAdd(botId: Long, name: String, whenToUse: String, steps: String, created: Long, updated: Long): Long {
        val v = ContentValues().apply {
            put("bot_id", botId); put("name", name); put("when_to_use", whenToUse); put("steps", steps)
            put("created_at", created); put("updated_at", updated)
        }
        return writableDatabase.insert("skills", null, v)
    }

    fun syncSkillUpdate(id: Long, botId: Long, name: String, whenToUse: String, steps: String, created: Long, updated: Long): Boolean {
        val v = ContentValues().apply {
            put("bot_id", botId); put("name", name); put("when_to_use", whenToUse); put("steps", steps)
            put("created_at", created); put("updated_at", updated)
        }
        return writableDatabase.update("skills", v, "id = ?", arrayOf(id.toString())) > 0
    }

    fun syncFileRows(): List<SyncFileRow> {
        val out = mutableListOf<SyncFileRow>()
        readableDatabase.rawQuery("SELECT name, bot_id, created_at FROM file_meta ORDER BY name ASC", null).use { c ->
            while (c.moveToNext()) out.add(SyncFileRow(c.getString(0), c.getLong(1), c.getLong(2)))
        }
        return out
    }

    fun syncFileDelete(name: String) { writableDatabase.delete("file_meta", "name = ?", arrayOf(name)) }

    // ---------- Per-bot Library (v1.33.0) ----------

    private fun readLibrary(c: Cursor) = LibraryEntry(
        c.getLong(0), c.getLong(1), c.getString(2), c.getString(3), c.getString(4), c.getString(5),
        c.getLong(6), c.getInt(7) != 0, c.getLong(8), c.getString(9), c.getLong(10), c.getString(11),
        c.getString(12), c.getString(13)
    )

    private val libraryCols = arrayOf("id", "bot_id", "kind", "title", "ref", "preview", "created_at", "pinned", "updated_at", "source", "bytes", "mime", "chat_title", "turn_text")

    /** All Library items for one bot, or all bots when botId <= 0. Newest first. */
    fun libraryItems(botId: Long = 0L): List<LibraryEntry> {
        val out = mutableListOf<LibraryEntry>()
        val where = if (botId > 0L) "bot_id = ?" else null
        val args = if (botId > 0L) arrayOf(botId.toString()) else null
        readableDatabase.query("library_items", libraryCols, where, args, null, null, "created_at DESC, id DESC").use { c ->
            while (c.moveToNext()) out.add(readLibrary(c))
        }
        return out
    }

    /** Adds one item. Files, images, pages and links with the same ref in the same bot are updated, not duplicated. */
    fun addLibrary(
        botId: Long, kind: String, title: String, ref: String, preview: String, at: Long,
        source: String = "", bytes: Long = 0L, mime: String = "", chatTitle: String = "", turnText: String = ""
    ): Long {
        val cleanTitle = title.trim().ifBlank { LibraryRules.kindLabel(kind) }
        if (kind != LibraryRules.RESULT && ref.isNotBlank()) {
            readableDatabase.query("library_items", arrayOf("id"), "bot_id = ? AND kind = ? AND ref = ?", arrayOf(botId.toString(), kind, ref), null, null, "id ASC", "1").use { c ->
                if (c.moveToFirst()) {
                    val id = c.getLong(0)
                    val v = ContentValues().apply {
                        put("title", cleanTitle); put("preview", preview); put("updated_at", at.coerceAtLeast(1L))
                        if (source.isNotBlank()) put("source", source)
                        if (bytes > 0L) put("bytes", bytes)
                        if (mime.isNotBlank()) put("mime", mime)
                        if (chatTitle.isNotBlank()) put("chat_title", chatTitle)
                        if (turnText.isNotBlank()) put("turn_text", turnText)
                    }
                    writableDatabase.update("library_items", v, "id = ?", arrayOf(id.toString()))
                    return id
                }
            }
        }
        val v = ContentValues().apply {
            put("bot_id", botId); put("kind", kind); put("title", cleanTitle); put("ref", ref); put("preview", preview)
            put("created_at", at); put("pinned", 0); put("updated_at", at.coerceAtLeast(1L))
            put("source", source); put("bytes", bytes); put("mime", mime); put("chat_title", chatTitle); put("turn_text", turnText)
        }
        return writableDatabase.insert("library_items", null, v)
    }

    /** Records a sent attachment in the bot's Library with chat, turn and size metadata. */
    fun recordAttachmentLibrary(
        botId: Long, kind: String, title: String, savedName: String, preview: String, at: Long,
        bytes: Long, mime: String, chatTitle: String, turnText: String
    ): Long {
        if (savedName.isNotBlank()) {
            val v = ContentValues().apply { put("name", savedName); put("bot_id", botId); put("created_at", at) }
            writableDatabase.insertWithOnConflict("file_meta", null, v, SQLiteDatabase.CONFLICT_REPLACE)
        }
        return addLibrary(
            botId, kind, title, savedName.ifBlank { title }, preview, at,
            source = "sent", bytes = bytes, mime = mime, chatTitle = chatTitle, turnText = turnText
        )
    }

    /** Adds a link found in a bot message once per bot and URL. */
    fun ensureLibraryLink(botId: Long, url: String, preview: String, at: Long): Long =
        addLibrary(botId, LibraryRules.LINK, LibraryRules.host(url), url, preview, at)

    fun renameLibrary(id: Long, title: String, at: Long) {
        val v = ContentValues().apply { put("title", title.trim()); put("updated_at", at.coerceAtLeast(1L)) }
        writableDatabase.update("library_items", v, "id = ?", arrayOf(id.toString()))
    }

    fun setLibraryPinned(id: Long, pinned: Boolean, at: Long) {
        val v = ContentValues().apply { put("pinned", if (pinned) 1 else 0); put("updated_at", at.coerceAtLeast(1L)) }
        writableDatabase.update("library_items", v, "id = ?", arrayOf(id.toString()))
    }

    fun deleteLibrary(id: Long) {
        writableDatabase.delete("library_items", "id = ?", arrayOf(id.toString()))
    }

    fun syncLibraryRows(): List<SyncLibraryRow> {
        val out = mutableListOf<SyncLibraryRow>()
        readableDatabase.query("library_items", libraryCols, null, null, null, null, "id ASC").use { c ->
            while (c.moveToNext()) {
                val e = readLibrary(c)
                out.add(SyncLibraryRow(e.id, e.botId, e.kind, e.title, e.ref, e.preview, e.at, e.pinned, e.updatedAt))
            }
        }
        return out
    }

    fun syncLibraryAdd(botId: Long, kind: String, title: String, ref: String, preview: String, createdAt: Long, pinned: Boolean, updatedAt: Long): Long {
        val v = ContentValues().apply {
            put("bot_id", botId); put("kind", kind); put("title", title); put("ref", ref); put("preview", preview)
            put("created_at", createdAt); put("pinned", if (pinned) 1 else 0); put("updated_at", updatedAt)
        }
        return writableDatabase.insert("library_items", null, v)
    }

    fun syncLibraryUpdate(id: Long, botId: Long, kind: String, title: String, ref: String, preview: String, createdAt: Long, pinned: Boolean, updatedAt: Long): Boolean {
        val v = ContentValues().apply {
            put("bot_id", botId); put("kind", kind); put("title", title); put("ref", ref); put("preview", preview)
            put("created_at", createdAt); put("pinned", if (pinned) 1 else 0); put("updated_at", updatedAt)
        }
        return writableDatabase.update("library_items", v, "id = ?", arrayOf(id.toString())) > 0
    }

    fun syncLibraryExists(id: Long): Boolean {
        readableDatabase.query("library_items", arrayOf("id"), "id = ?", arrayOf(id.toString()), null, null, null, "1").use { c -> return c.moveToFirst() }
    }

    // ---------- Vault (v1.34.0): password column holds AES-GCM ciphertext only ----------

    private fun readVault(c: Cursor) = VaultRow(
        c.getLong(0), c.getString(1), c.getString(2), c.getString(3), c.getString(4), c.getString(5), c.getLong(6), c.getLong(7),
        c.getLong(8), c.getString(9), c.getString(10), c.getLong(11)
    )

    private val vaultCols = arrayOf("id", "site", "url", "username", "password_enc", "note", "created_at", "updated_at", "bot_id", "kind", "name", "last_used_at")

    fun vaultRows(): List<VaultRow> {
        val out = mutableListOf<VaultRow>()
        readableDatabase.query("vault_items", vaultCols, null, null, null, null, "site COLLATE NOCASE ASC, id ASC").use { c ->
            while (c.moveToNext()) out.add(readVault(c))
        }
        return out
    }

    fun vaultRow(id: Long): VaultRow? {
        readableDatabase.query("vault_items", vaultCols, "id = ?", arrayOf(id.toString()), null, null, null, "1").use { c ->
            if (c.moveToFirst()) return readVault(c)
        }
        return null
    }

    fun addVaultItem(site: String, url: String, username: String, passwordEnc: String, note: String, at: Long, botId: Long = 1L, kind: String = "login", name: String = "", lastUsedAt: Long = 0L): Long {
        val v = ContentValues().apply {
            put("site", site); put("url", url); put("username", username); put("password_enc", passwordEnc)
            put("note", note); put("created_at", at); put("updated_at", at.coerceAtLeast(1L))
            put("bot_id", botId); put("kind", kind); put("name", name.ifBlank { site }); put("last_used_at", lastUsedAt)
        }
        return writableDatabase.insert("vault_items", null, v)
    }

    fun updateVaultItem(id: Long, site: String, url: String, username: String, passwordEnc: String, note: String, at: Long, botId: Long = 1L, kind: String = "login", name: String = "", lastUsedAt: Long = 0L): Boolean {
        val v = ContentValues().apply {
            put("site", site); put("url", url); put("username", username); put("password_enc", passwordEnc); put("note", note)
            put("updated_at", at.coerceAtLeast(1L)); put("bot_id", botId); put("kind", kind)
            put("name", name.ifBlank { site }); put("last_used_at", lastUsedAt)
        }
        return writableDatabase.update("vault_items", v, "id = ?", arrayOf(id.toString())) > 0
    }

    fun deleteVaultItem(id: Long) {
        writableDatabase.delete("vault_items", "id = ?", arrayOf(id.toString()))
    }

    fun touchVaultLastUsed(id: Long, at: Long): Boolean {
        val v = ContentValues().apply { put("last_used_at", at) }
        return writableDatabase.update("vault_items", v, "id = ?", arrayOf(id.toString())) > 0
    }

    fun vaultMeta(key: String): String? {
        readableDatabase.query("vault_meta", arrayOf("value"), "key = ?", arrayOf(key), null, null, null, "1").use { c ->
            if (c.moveToFirst()) return c.getString(0)
        }
        return null
    }

    fun setVaultMeta(key: String, value: String) {
        val v = ContentValues().apply { put("key", key); put("value", value) }
        writableDatabase.insertWithOnConflict("vault_meta", null, v, SQLiteDatabase.CONFLICT_REPLACE)
    }

    // ---------- Custom providers (piece 39): key_enc is ciphertext only ----------

    private val providerCols = arrayOf("id", "name", "base_url", "model", "key_enc", "enabled", "created_at", "updated_at")

    private fun readProvider(c: Cursor) = CustomProvider(
        c.getLong(0), c.getString(1), c.getString(2), c.getString(3), c.getString(4),
        c.getInt(5) != 0, c.getLong(6), c.getLong(7)
    )

    override fun providerRows(): List<CustomProvider> {
        val out = mutableListOf<CustomProvider>()
        readableDatabase.query("custom_providers", providerCols, null, null, null, null, "id ASC").use { c ->
            while (c.moveToNext()) out.add(readProvider(c))
        }
        return out
    }

    override fun providerRow(id: Long): CustomProvider? {
        readableDatabase.query("custom_providers", providerCols, "id = ?", arrayOf(id.toString()), null, null, null, "1").use { c ->
            if (c.moveToFirst()) return readProvider(c)
        }
        return null
    }

    override fun addProvider(name: String, baseUrl: String, model: String, keyEnc: String, enabled: Boolean, at: Long): Long {
        val v = ContentValues().apply {
            put("name", name); put("base_url", baseUrl); put("model", model); put("key_enc", keyEnc)
            put("enabled", if (enabled) 1 else 0); put("created_at", at); put("updated_at", at.coerceAtLeast(1L))
        }
        return writableDatabase.insert("custom_providers", null, v)
    }

    override fun updateProvider(id: Long, name: String, baseUrl: String, model: String, keyEnc: String, enabled: Boolean, updatedAt: Long): Boolean {
        val v = ContentValues().apply {
            put("name", name); put("base_url", baseUrl); put("model", model); put("key_enc", keyEnc)
            put("enabled", if (enabled) 1 else 0); put("updated_at", updatedAt.coerceAtLeast(1L))
        }
        return writableDatabase.update("custom_providers", v, "id = ?", arrayOf(id.toString())) > 0
    }

    override fun deleteProvider(id: Long): Boolean =
        writableDatabase.delete("custom_providers", "id = ?", arrayOf(id.toString())) > 0

    // ---------- Auto Review rules (piece 36) ----------

    private fun readAutoRule(c: Cursor) = AutoRule(
        c.getLong(0), c.getString(1), c.getInt(2) != 0, c.getString(3), c.getString(4), c.getString(5), c.getLong(6), c.getLong(7)
    )

    override fun autoRules(): List<AutoRule> {
        val out = mutableListOf<AutoRule>()
        readableDatabase.query("auto_review_rules", arrayOf("id", "name", "enabled", "action_type", "match_text", "outcome", "created_at", "updated_at"), null, null, null, null, "id ASC").use { c ->
            while (c.moveToNext()) out.add(readAutoRule(c))
        }
        return out
    }

    fun addAutoRule(name: String, enabled: Boolean, actionType: String, match: String, outcome: String, at: Long): Long {
        val v = ContentValues().apply {
            put("name", name); put("enabled", if (enabled) 1 else 0); put("action_type", actionType)
            put("match_text", match); put("outcome", outcome); put("created_at", at); put("updated_at", at.coerceAtLeast(1L))
        }
        return writableDatabase.insert("auto_review_rules", null, v)
    }

    fun updateAutoRule(id: Long, name: String, enabled: Boolean, actionType: String, match: String, outcome: String, at: Long): Boolean {
        val v = ContentValues().apply {
            put("name", name); put("enabled", if (enabled) 1 else 0); put("action_type", actionType)
            put("match_text", match); put("outcome", outcome); put("updated_at", at.coerceAtLeast(1L))
        }
        return writableDatabase.update("auto_review_rules", v, "id = ?", arrayOf(id.toString())) > 0
    }

    fun deleteAutoRule(id: Long) {
        writableDatabase.delete("auto_review_rules", "id = ?", arrayOf(id.toString()))
    }

    override fun addAutoRunLog(at: Long, rule: String, action: String, outcome: String): Long =
        addAutoRunLog(at, AutoReviewRules.GLOBAL_SOURCE, rule, action, outcome)

    override fun addAutoRunLog(at: Long, source: String, rule: String, action: String, outcome: String): Long {
        val label = AutoReviewRules.sourceLabel(source).ifEmpty { AutoReviewRules.GLOBAL_SOURCE }
        val v = ContentValues().apply { put("at", at); put("rule", rule); put("action", action); put("outcome", outcome); put("source", label) }
        val id = writableDatabase.insert("auto_review_log", null, v)
        writableDatabase.execSQL("DELETE FROM auto_review_log WHERE id NOT IN (SELECT id FROM auto_review_log ORDER BY id DESC LIMIT ${AutoReviewRules.MAX_LOG})")
        return id
    }

    override fun autoReviewMode(botId: Long): String = AutoReviewRules.normalizeMode(bot(botId)?.autoReview)

    fun autoRunLog(limit: Int = AutoReviewRules.MAX_LOG): List<AutoRunEntry> {
        val out = mutableListOf<AutoRunEntry>()
        val n = limit.coerceIn(1, AutoReviewRules.MAX_LOG)
        readableDatabase.query("auto_review_log", arrayOf("id", "at", "rule", "action", "outcome", "source"), null, null, null, null, "id DESC", n.toString()).use { c ->
            while (c.moveToNext()) out.add(AutoRunEntry(c.getLong(0), c.getLong(1), c.getString(2), c.getString(3), c.getString(4), c.getString(5).ifBlank { AutoReviewRules.GLOBAL_SOURCE }))
        }
        return out
    }

    fun syncAutoRuleRows(): List<AutoRule> = autoRules()

    fun syncAutoRuleAdd(name: String, enabled: Boolean, actionType: String, match: String, outcome: String, createdAt: Long, updatedAt: Long): Long {
        val v = ContentValues().apply {
            put("name", name); put("enabled", if (enabled) 1 else 0); put("action_type", actionType)
            put("match_text", match); put("outcome", outcome); put("created_at", createdAt); put("updated_at", updatedAt.coerceAtLeast(1L))
        }
        return writableDatabase.insert("auto_review_rules", null, v)
    }

    fun syncAutoRuleUpdate(id: Long, name: String, enabled: Boolean, actionType: String, match: String, outcome: String, updatedAt: Long): Boolean {
        val v = ContentValues().apply {
            put("name", name); put("enabled", if (enabled) 1 else 0); put("action_type", actionType)
            put("match_text", match); put("outcome", outcome); put("updated_at", updatedAt.coerceAtLeast(1L))
        }
        return writableDatabase.update("auto_review_rules", v, "id = ?", arrayOf(id.toString())) > 0
    }

    fun syncAutoRuleDelete(id: Long) {
        writableDatabase.delete("auto_review_rules", "id = ?", arrayOf(id.toString()))
    }

    private fun createLrwEventsTable(db: SQLiteDatabase) {
        db.execSQL("CREATE TABLE IF NOT EXISTS lrw_events (id TEXT PRIMARY KEY, at INTEGER NOT NULL, bot TEXT NOT NULL DEFAULT 'Rook', name TEXT NOT NULL DEFAULT '', kind TEXT NOT NULL, outcome TEXT NOT NULL DEFAULT 'ok', amount_cents INTEGER, sorter TEXT NOT NULL DEFAULT '', ref TEXT NOT NULL DEFAULT '')")
    }

    /** Mirrors the workspace event log on the phone. Abliterated never reaches this call. */
    fun replaceLrwEvents(events: JSONArray) {
        val db = writableDatabase
        db.beginTransaction()
        try {
            db.delete("lrw_events", null, null)
            for (i in 0 until events.length()) {
                val e = events.optJSONObject(i) ?: continue
                val v = ContentValues().apply {
                    put("id", e.optString("id"))
                    put("at", e.optLong("at"))
                    put("bot", e.optString("bot", "Rook"))
                    put("name", e.optString("name"))
                    put("kind", e.optString("kind"))
                    put("outcome", e.optString("outcome", "ok"))
                    if (e.has("amountCents") && !e.isNull("amountCents")) put("amount_cents", e.optLong("amountCents")) else putNull("amount_cents")
                    put("sorter", e.optString("sorter"))
                    put("ref", e.optString("ref"))
                }
                db.insertWithOnConflict("lrw_events", null, v, SQLiteDatabase.CONFLICT_REPLACE)
            }
            db.setTransactionSuccessful()
        } finally { db.endTransaction() }
    }

    fun lrwEventCount(): Int {
        readableDatabase.rawQuery("SELECT COUNT(*) FROM lrw_events", null).use { c -> return if (c.moveToFirst()) c.getInt(0) else 0 }
    }

    private fun createBookingsTables(db: SQLiteDatabase) {
        db.execSQL("CREATE TABLE IF NOT EXISTS bookings (id INTEGER PRIMARY KEY AUTOINCREMENT, place TEXT NOT NULL DEFAULT '', datetime TEXT NOT NULL DEFAULT '', what TEXT NOT NULL DEFAULT '', status TEXT NOT NULL DEFAULT 'booked', page_url TEXT NOT NULL DEFAULT '', price TEXT NOT NULL DEFAULT '', created_at INTEGER NOT NULL DEFAULT 0, updated_at INTEGER NOT NULL DEFAULT 0, bot_id INTEGER NOT NULL DEFAULT 1)")
        db.execSQL("CREATE TABLE IF NOT EXISTS payments (id INTEGER PRIMARY KEY AUTOINCREMENT, merchant TEXT NOT NULL DEFAULT '', item TEXT NOT NULL DEFAULT '', amount TEXT NOT NULL DEFAULT '', total TEXT NOT NULL DEFAULT '', last4 TEXT NOT NULL DEFAULT '', status TEXT NOT NULL DEFAULT 'approved', page_url TEXT NOT NULL DEFAULT '', created_at INTEGER NOT NULL DEFAULT 0, bot_id INTEGER NOT NULL DEFAULT 1)")
    }


    // ---------- Piece 68: My details, bookings and payments (last 4 only, no card secrets) ----------
    override fun myDetailsJson(): String = vaultMeta("my_details") ?: ""

    override fun saveMyDetailsJson(json: String) { setVaultMeta("my_details", json) }

    private fun readBooking(c: Cursor) = BookingRow(
        c.getLong(0), c.getString(1), c.getString(2), c.getString(3), c.getString(4), c.getString(5), c.getString(6),
        c.getLong(7), c.getLong(8), c.getLong(9)
    )

    override fun bookings(): List<BookingRow> {
        val out = mutableListOf<BookingRow>()
        readableDatabase.query("bookings", arrayOf("id", "place", "datetime", "what", "status", "page_url", "price", "created_at", "updated_at", "bot_id"), null, null, null, null, "created_at DESC, id DESC").use { c ->
            while (c.moveToNext()) out.add(readBooking(c))
        }
        return out
    }

    override fun addBooking(entry: BookingRow): BookingRow {
        val now = entry.createdAt.coerceAtLeast(1L)
        val v = ContentValues().apply {
            put("place", entry.place); put("datetime", entry.dateTime); put("what", entry.what); put("status", entry.status)
            put("page_url", entry.pageUrl); put("price", entry.price); put("created_at", now)
            put("updated_at", entry.updatedAt.coerceAtLeast(now)); put("bot_id", entry.botId)
        }
        val id = writableDatabase.insert("bookings", null, v)
        return entry.copy(id = id, createdAt = now)
    }

    override fun updateBookingStatus(id: Long, status: String, at: Long): BookingRow? {
        val v = ContentValues().apply { put("status", status); put("updated_at", at.coerceAtLeast(1L)) }
        writableDatabase.update("bookings", v, "id = ?", arrayOf(id.toString()))
        return bookings().firstOrNull { it.id == id }
    }

    private fun readPayment(c: Cursor) = PaymentRow(
        c.getLong(0), c.getString(1), c.getString(2), c.getString(3), c.getString(4), c.getString(5), c.getString(6),
        c.getString(7), c.getLong(8), c.getLong(9)
    )

    override fun payments(): List<PaymentRow> {
        val out = mutableListOf<PaymentRow>()
        readableDatabase.query("payments", arrayOf("id", "merchant", "item", "amount", "total", "last4", "status", "page_url", "created_at", "bot_id"), null, null, null, null, "created_at DESC, id DESC").use { c ->
            while (c.moveToNext()) out.add(readPayment(c))
        }
        return out
    }

    override fun addPayment(entry: PaymentRow): PaymentRow {
        val now = entry.createdAt.coerceAtLeast(1L)
        val last4 = entry.last4.filter { it.isDigit() }.takeLast(4)
        val v = ContentValues().apply {
            put("merchant", entry.merchant); put("item", entry.item); put("amount", entry.amount); put("total", entry.total)
            put("last4", last4); put("status", entry.status); put("page_url", entry.pageUrl)
            put("created_at", now); put("bot_id", entry.botId)
        }
        val id = writableDatabase.insert("payments", null, v)
        return entry.copy(id = id, last4 = last4, createdAt = now)
    }

    // ---------- Piece 87: taught routines ----------

    private fun createTaughtRoutinesTable(db: SQLiteDatabase) {
        db.execSQL("CREATE TABLE IF NOT EXISTS taught_routines (id INTEGER PRIMARY KEY AUTOINCREMENT, bot_id INTEGER NOT NULL DEFAULT 1, channel_id INTEGER NOT NULL DEFAULT 1, name TEXT NOT NULL, description TEXT NOT NULL DEFAULT '', steps_json TEXT NOT NULL DEFAULT '[]', created_at INTEGER NOT NULL, updated_at INTEGER NOT NULL)")
    }

    private fun parseRoutineSteps(json: String): List<RoutineStep> {
        val out = mutableListOf<RoutineStep>()
        try {
            val arr = JSONArray(json.ifBlank { "[]" })
            for (i in 0 until arr.length()) RoutineStep.fromJson(arr.optJSONObject(i))?.let { out.add(it) }
        } catch (e: Exception) { }
        return out
    }

    private fun stepsJson(steps: List<RoutineStep>): String = JSONArray().apply {
        for (s in steps) put(s.toJson())
    }.toString()

    private fun readTaught(c: Cursor): TaughtRoutine = TaughtRoutine(
        c.getLong(0), c.getString(1), c.getString(2), c.getLong(3), c.getLong(4),
        parseRoutineSteps(c.getString(5)), c.getLong(6), c.getLong(7)
    )

    override fun taughtRoutines(botId: Long, channelId: Long): List<TaughtRoutine> {
        val out = mutableListOf<TaughtRoutine>()
        readableDatabase.query("taught_routines", arrayOf("id", "name", "description", "bot_id", "channel_id", "steps_json", "created_at", "updated_at"), "bot_id = ? AND channel_id = ?", arrayOf(botId.toString(), channelId.toString()), null, null, "updated_at DESC, id DESC").use { c ->
            while (c.moveToNext()) out.add(readTaught(c))
        }
        return out
    }

    override fun allTaughtRoutines(): List<TaughtRoutine> {
        val out = mutableListOf<TaughtRoutine>()
        readableDatabase.query("taught_routines", arrayOf("id", "name", "description", "bot_id", "channel_id", "steps_json", "created_at", "updated_at"), null, null, null, null, "id ASC").use { c ->
            while (c.moveToNext()) out.add(readTaught(c))
        }
        return out
    }

    override fun taughtRoutine(id: Long): TaughtRoutine? {
        readableDatabase.query("taught_routines", arrayOf("id", "name", "description", "bot_id", "channel_id", "steps_json", "created_at", "updated_at"), "id = ?", arrayOf(id.toString()), null, null, null, "1").use { c ->
            if (c.moveToFirst()) return readTaught(c)
        }
        return null
    }

    override fun addTaughtRoutine(routine: TaughtRoutine): Long {
        val now = System.currentTimeMillis()
        val clean = TaughtRoutineRules.normalize(routine)
        val v = ContentValues().apply {
            put("bot_id", clean.botId); put("channel_id", clean.channelId); put("name", clean.name)
            put("description", clean.description); put("steps_json", stepsJson(clean.steps))
            put("created_at", clean.createdAt.takeIf { it > 0L } ?: now); put("updated_at", clean.updatedAt.takeIf { it > 0L } ?: now)
        }
        return writableDatabase.insert("taught_routines", null, v)
    }

    override fun updateTaughtRoutine(routine: TaughtRoutine): Boolean {
        val clean = TaughtRoutineRules.normalize(routine)
        val v = ContentValues().apply {
            put("bot_id", clean.botId); put("channel_id", clean.channelId); put("name", clean.name)
            put("description", clean.description); put("steps_json", stepsJson(clean.steps)); put("updated_at", clean.updatedAt)
        }
        return writableDatabase.update("taught_routines", v, "id = ?", arrayOf(clean.id.toString())) > 0
    }

    override fun deleteTaughtRoutine(id: Long) {
        writableDatabase.delete("taught_routines", "id = ?", arrayOf(id.toString()))
    }

    fun syncTaughtRoutineRows(): List<SyncTaughtRoutineRow> {
        val out = mutableListOf<SyncTaughtRoutineRow>()
        readableDatabase.rawQuery("SELECT id, name, description, bot_id, channel_id, steps_json, created_at, updated_at FROM taught_routines ORDER BY id ASC", null).use { c ->
            while (c.moveToNext()) out.add(SyncTaughtRoutineRow(c.getLong(0), c.getString(1), c.getString(2), c.getLong(3), c.getLong(4), c.getString(5), c.getLong(6), c.getLong(7)))
        }
        return out
    }

    fun syncTaughtRoutineAdd(name: String, description: String, botId: Long, channelId: Long, stepsJson: String, created: Long, updated: Long): Long {
        val v = ContentValues().apply {
            put("bot_id", botId); put("channel_id", channelId); put("name", name); put("description", description)
            put("steps_json", stepsJson); put("created_at", created); put("updated_at", updated)
        }
        return writableDatabase.insert("taught_routines", null, v)
    }

    fun syncTaughtRoutineUpdate(id: Long, name: String, description: String, botId: Long, channelId: Long, stepsJson: String, created: Long, updated: Long): Boolean {
        val v = ContentValues().apply {
            put("bot_id", botId); put("channel_id", channelId); put("name", name); put("description", description)
            put("steps_json", stepsJson); put("created_at", created); put("updated_at", updated)
        }
        return writableDatabase.update("taught_routines", v, "id = ?", arrayOf(id.toString())) > 0
    }

    private fun createRunQueueTable(db: SQLiteDatabase) {
        db.execSQL("CREATE TABLE IF NOT EXISTS run_queue (id INTEGER PRIMARY KEY AUTOINCREMENT, bot_id INTEGER NOT NULL DEFAULT 1, bot_name TEXT NOT NULL DEFAULT 'Rook', prompt TEXT NOT NULL, started_at INTEGER NOT NULL, step INTEGER NOT NULL DEFAULT 0, last_note TEXT NOT NULL DEFAULT '', status TEXT NOT NULL DEFAULT 'queued', result TEXT NOT NULL DEFAULT '', finished_at INTEGER NOT NULL DEFAULT 0, notified INTEGER NOT NULL DEFAULT 0, delivered INTEGER NOT NULL DEFAULT 0, away INTEGER NOT NULL DEFAULT 0, source TEXT NOT NULL DEFAULT 'chat', action_log TEXT NOT NULL DEFAULT '', kind TEXT NOT NULL DEFAULT 'run', video_json TEXT NOT NULL DEFAULT '', machine_id TEXT NOT NULL DEFAULT '', machine_name TEXT NOT NULL DEFAULT '', machine_choice TEXT NOT NULL DEFAULT 'auto', machine_reason TEXT NOT NULL DEFAULT '', machine_lost INTEGER NOT NULL DEFAULT 0, handoff_id TEXT NOT NULL DEFAULT '')")
        db.execSQL("CREATE INDEX IF NOT EXISTS run_queue_status ON run_queue(status)")
    }

    private fun readRun(c: Cursor): RunRecord = RunRecord(
        c.getLong(0), c.getLong(1), c.getString(2), c.getString(3), c.getLong(4), c.getInt(5), c.getString(6),
        c.getString(7), c.getString(8), c.getLong(9), c.getInt(10) != 0, c.getInt(11) != 0, c.getInt(12) != 0, c.getString(13),
        try { c.getString(14) ?: "" } catch (e: Exception) { "" },
        try { c.getString(15) ?: "run" } catch (e: Exception) { "run" },
        try { c.getString(16) ?: "" } catch (e: Exception) { "" },
        try { c.getString(17) ?: "" } catch (e: Exception) { "" }.ifBlank { "this" },
        try { c.getString(18) ?: "" } catch (e: Exception) { "" },
        try { c.getString(19) ?: "auto" } catch (e: Exception) { "auto" },
        try { c.getString(20) ?: "" } catch (e: Exception) { "" },
        try { c.getInt(21) != 0 } catch (e: Exception) { false },
        try { c.getString(22) ?: "" } catch (e: Exception) { "" }
    )

    private val runCols = arrayOf("id", "bot_id", "bot_name", "prompt", "started_at", "step", "last_note", "status", "result", "finished_at", "notified", "delivered", "away", "source", "action_log", "kind", "video_json", "machine_id", "machine_name", "machine_choice", "machine_reason", "machine_lost", "handoff_id")


    override fun addVideoRun(botId: Long, botName: String, prompt: String, source: String, startedAt: Long, status: String, videoJson: String): Long {
        val v = ContentValues().apply {
            put("bot_id", botId); put("bot_name", botName); put("prompt", prompt); put("started_at", startedAt)
            put("step", 0); put("last_note", VideoRules.PROGRESS); put("status", status); put("result", "")
            put("finished_at", 0L); put("notified", 0); put("delivered", 0); put("away", 0); put("source", source)
            put("kind", "video"); put("video_json", videoJson)
        }
        return writableDatabase.insert("run_queue", null, v)
    }

    override fun activeVideoRuns(): List<RunRecord> {
        val out = mutableListOf<RunRecord>()
        readableDatabase.query("run_queue", runCols, "kind = ? AND status IN (?, ?)", arrayOf("video", RunQueueStatus.QUEUED, RunQueueStatus.RUNNING), null, null, "id ASC").use { c ->
            while (c.moveToNext()) out.add(readRun(c))
        }
        return out
    }

    override fun videoRuns(limit: Int): List<RunRecord> {
        val out = mutableListOf<RunRecord>()
        readableDatabase.query("run_queue", runCols, "kind = ?", arrayOf("video"), null, null, "id DESC", limit.toString()).use { c ->
            while (c.moveToNext()) out.add(readRun(c))
        }
        return out
    }

    fun updateVideoJob(id: Long, status: String, result: String, finishedAt: Long, lastNote: String, videoJson: String) {
        val v = ContentValues().apply {
            put("status", status); put("result", result.take(8000)); put("last_note", lastNote.take(300))
            put("video_json", videoJson.take(80000))
            if (finishedAt > 0L) put("finished_at", finishedAt)
        }
        writableDatabase.update("run_queue", v, "id = ?", arrayOf(id.toString()))
    }

    fun updateVideoLastNote(id: Long, lastNote: String) {
        writableDatabase.update("run_queue", ContentValues().apply { put("last_note", lastNote.take(300)) }, "id = ?", arrayOf(id.toString()))
    }

    override fun addRun(botId: Long, botName: String, prompt: String, source: String, startedAt: Long): Long {
        val v = ContentValues().apply {
            put("bot_id", botId); put("bot_name", botName); put("prompt", prompt); put("started_at", startedAt)
            put("step", 0); put("last_note", ""); put("status", RunQueueStatus.QUEUED); put("result", "")
            put("finished_at", 0L); put("notified", 0); put("delivered", 0); put("away", 0); put("source", source)
            put("machine_id", MachineIdentity.id(appContext)); put("machine_name", MachineIdentity.name(appContext))
            put("machine_choice", "this"); put("machine_reason", "This job was started on this phone."); put("machine_lost", 0)
        }
        return writableDatabase.insert("run_queue", null, v)
    }

    override fun addRunAssigned(botId: Long, botName: String, prompt: String, source: String, startedAt: Long, machineId: String, machineName: String, machineChoice: String, machineReason: String, status: String): Long {
        val v = ContentValues().apply {
            put("bot_id", botId); put("bot_name", botName); put("prompt", prompt); put("started_at", startedAt)
            put("step", 0); put("last_note", ""); put("status", status); put("result", "")
            put("finished_at", 0L); put("notified", 0); put("delivered", 0); put("away", 0); put("source", source)
            put("machine_id", machineId); put("machine_name", machineName)
            put("machine_choice", machineChoice); put("machine_reason", machineReason); put("machine_lost", 0)
        }
        return writableDatabase.insert("run_queue", null, v)
    }

    fun addRunHandoff(botId: Long, botName: String, prompt: String, source: String, startedAt: Long, machineId: String, machineName: String, machineChoice: String, machineReason: String, handoffId: String, status: String = RunQueueStatus.QUEUED): Long {
        val v = ContentValues().apply {
            put("bot_id", botId); put("bot_name", botName); put("prompt", prompt); put("started_at", startedAt)
            put("step", 0); put("last_note", ""); put("status", status); put("result", "")
            put("finished_at", 0L); put("notified", 0); put("delivered", 0); put("away", 0); put("source", source)
            put("machine_id", machineId); put("machine_name", machineName)
            put("machine_choice", machineChoice); put("machine_reason", machineReason); put("machine_lost", 0)
            put("handoff_id", handoffId)
        }
        return writableDatabase.insert("run_queue", null, v)
    }

    fun runByHandoff(handoffId: String): RunRecord? {
        if (handoffId.isBlank()) return null
        readableDatabase.query("run_queue", runCols, "handoff_id = ?", arrayOf(handoffId), null, null, "id DESC", "1").use { c ->
            return if (c.moveToFirst()) readRun(c) else null
        }
    }

    fun updateRunFromHandoff(id: Long, status: String, note: String, result: String, finishedAt: Long) {
        val v = ContentValues().apply {
            put("status", status); put("last_note", note.take(300)); put("result", result.take(8000))
            put("finished_at", finishedAt); put("delivered", 0); put("machine_lost", 0)
        }
        writableDatabase.update("run_queue", v, "id = ?", arrayOf(id.toString()))
    }

    fun clearRunHandoff(id: Long) {
        writableDatabase.update("run_queue", ContentValues().apply { put("handoff_id", "") }, "id = ?", arrayOf(id.toString()))
    }

    override fun updateRunMachine(id: Long, machineId: String, machineName: String, machineChoice: String, machineReason: String) {
        val v = ContentValues().apply {
            put("machine_id", machineId); put("machine_name", machineName)
            put("machine_choice", machineChoice); put("machine_reason", machineReason); put("machine_lost", 0)
        }
        writableDatabase.update("run_queue", v, "id = ?", arrayOf(id.toString()))
    }

    override fun restartRun(id: Long, machineId: String, machineName: String, machineChoice: String, machineReason: String, at: Long) {
        val v = ContentValues().apply {
            put("status", RunQueueStatus.QUEUED); put("result", ""); put("finished_at", 0L)
            put("away", 0); put("delivered", 0); put("step", 0); put("last_note", "")
            put("machine_id", machineId); put("machine_name", machineName)
            put("machine_choice", machineChoice); put("machine_reason", machineReason); put("machine_lost", 0)
        }
        writableDatabase.update("run_queue", v, "id = ?", arrayOf(id.toString()))
    }

    override fun markRunMachineLost(id: Long, result: String, finishedAt: Long) {
        val v = ContentValues().apply {
            put("status", RunQueueStatus.INTERRUPTED); put("result", result.take(8000)); put("finished_at", finishedAt)
            put("away", 1); put("machine_lost", 1); put("delivered", 0)
        }
        writableDatabase.update("run_queue", v, "id = ? AND status IN (?, ?)", arrayOf(id.toString(), RunQueueStatus.QUEUED, RunQueueStatus.RUNNING))
    }

    private fun createMachinesTable(db: SQLiteDatabase) {
        db.execSQL("CREATE TABLE IF NOT EXISTS machines (id TEXT PRIMARY KEY, name TEXT NOT NULL DEFAULT '', platform TEXT NOT NULL DEFAULT 'phone', app_version TEXT NOT NULL DEFAULT '', last_seen INTEGER NOT NULL DEFAULT 0, can_long INTEGER NOT NULL DEFAULT 0, updated_at INTEGER NOT NULL DEFAULT 0, deleted INTEGER NOT NULL DEFAULT 0, name_updated_at INTEGER NOT NULL DEFAULT 0)")
    }

    private fun createHandoffsTable(db: SQLiteDatabase) {
        db.execSQL("CREATE TABLE IF NOT EXISTS handoffs (id TEXT PRIMARY KEY, target_machine_id TEXT NOT NULL DEFAULT '', target_machine_name TEXT NOT NULL DEFAULT '', asker_machine_id TEXT NOT NULL DEFAULT '', asker_machine_name TEXT NOT NULL DEFAULT '', bot_id INTEGER NOT NULL DEFAULT 1, bot_name TEXT NOT NULL DEFAULT 'Rook', prompt TEXT NOT NULL DEFAULT '', settings_json TEXT NOT NULL DEFAULT '{}', queued_at INTEGER NOT NULL DEFAULT 0, state TEXT NOT NULL DEFAULT 'queued', taken_by TEXT NOT NULL DEFAULT '', taken_at INTEGER NOT NULL DEFAULT 0, started_at INTEGER NOT NULL DEFAULT 0, progress TEXT NOT NULL DEFAULT '', progress_at INTEGER NOT NULL DEFAULT 0, result TEXT NOT NULL DEFAULT '', files_json TEXT NOT NULL DEFAULT '[]', cancel_requested INTEGER NOT NULL DEFAULT 0, cancelled_by TEXT NOT NULL DEFAULT '', cancelled_at INTEGER NOT NULL DEFAULT 0, missing_key INTEGER NOT NULL DEFAULT 0, updated_at INTEGER NOT NULL DEFAULT 0, expires_at INTEGER NOT NULL DEFAULT 0, finished_at INTEGER NOT NULL DEFAULT 0, source_run_id INTEGER NOT NULL DEFAULT 0)")
    }

    fun saveHandoff(h: Handoff) {
        val v = ContentValues().apply {
            put("id", h.id); put("target_machine_id", h.targetMachineId); put("target_machine_name", h.targetMachineName)
            put("asker_machine_id", h.askerMachineId); put("asker_machine_name", h.askerMachineName)
            put("bot_id", h.botId); put("bot_name", h.botName); put("prompt", h.prompt)
            put("settings_json", HandoffRules.sanitizeSettings(h.settings).toString()); put("queued_at", h.queuedAt)
            put("state", HandoffRules.normalizeState(h.state)); put("taken_by", h.takenBy); put("taken_at", h.takenAt)
            put("started_at", h.startedAt); put("progress", h.progress); put("progress_at", h.progressAt)
            put("result", h.result); put("files_json", JSONArray().apply {
                for (f in h.files) put(JSONObject().apply {
                    put("name", f.name); put("path", f.path); put("machineId", f.machineId); put("machineName", f.machineName)
                })
            }.toString())
            put("cancel_requested", if (h.cancelRequested) 1 else 0); put("cancelled_by", h.cancelledBy); put("cancelled_at", h.cancelledAt)
            put("missing_key", if (h.missingKey) 1 else 0); put("updated_at", h.updatedAt); put("expires_at", h.expiresAt)
            put("finished_at", h.finishedAt); put("source_run_id", h.sourceRunId)
        }
        writableDatabase.insertWithOnConflict("handoffs", null, v, SQLiteDatabase.CONFLICT_REPLACE)
    }

    private fun readHandoff(c: Cursor): Handoff {
        val files = ArrayList<HandoffFile>()
        try {
            val arr = JSONArray(c.getString(17) ?: "[]")
            for (i in 0 until arr.length()) {
                val f = arr.optJSONObject(i) ?: continue
                val path = f.optString("path")
                val mid = f.optString("machineId")
                if (path.isNotBlank() && mid.isNotBlank()) files.add(HandoffFile(f.optString("name"), path, mid, f.optString("machineName")))
            }
        } catch (e: Exception) { }
        val settings = try { JSONObject(c.getString(8) ?: "{}") } catch (e: Exception) { JSONObject() }
        return Handoff(
            id = c.getString(0), targetMachineId = c.getString(1), targetMachineName = c.getString(2),
            askerMachineId = c.getString(3), askerMachineName = c.getString(4), botId = c.getLong(5), botName = c.getString(6),
            prompt = c.getString(7), settings = settings, queuedAt = c.getLong(9), state = c.getString(10),
            takenBy = c.getString(11), takenAt = c.getLong(12), startedAt = c.getLong(13), progress = c.getString(14),
            progressAt = c.getLong(15), result = c.getString(16), files = files, cancelRequested = c.getInt(18) != 0,
            cancelledBy = c.getString(19), cancelledAt = c.getLong(20), missingKey = c.getInt(21) != 0,
            updatedAt = c.getLong(22), expiresAt = c.getLong(23), finishedAt = c.getLong(24), sourceRunId = c.getLong(25)
        )
    }

    private val handoffCols = arrayOf("id", "target_machine_id", "target_machine_name", "asker_machine_id", "asker_machine_name", "bot_id", "bot_name", "prompt", "settings_json", "queued_at", "state", "taken_by", "taken_at", "started_at", "progress", "progress_at", "result", "files_json", "cancel_requested", "cancelled_by", "cancelled_at", "missing_key", "updated_at", "expires_at", "finished_at", "source_run_id")

    fun handoff(id: String): Handoff? {
        if (id.isBlank()) return null
        readableDatabase.query("handoffs", handoffCols, "id = ?", arrayOf(id), null, null, null, "1").use { c ->
            return if (c.moveToFirst()) readHandoff(c) else null
        }
    }

    fun allHandoffs(): List<Handoff> {
        val out = mutableListOf<Handoff>()
        readableDatabase.query("handoffs", handoffCols, null, null, null, null, "queued_at ASC, id ASC").use { c ->
            while (c.moveToNext()) out.add(readHandoff(c))
        }
        return out
    }

    private fun readMachine(c: Cursor): Machine = Machine(
        id = c.getString(0), name = c.getString(1), platform = c.getString(2), appVersion = c.getString(3),
        lastSeen = c.getLong(4), canLong = c.getInt(5) != 0, updatedAt = c.getLong(6),
        deleted = c.getInt(7) != 0, nameUpdatedAt = c.getLong(8)
    )

    override fun saveMachine(m: Machine) {
        val c = MachineRules.normalize(m)
        val v = ContentValues().apply {
            put("id", c.id); put("name", c.name); put("platform", c.platform); put("app_version", c.appVersion)
            put("last_seen", c.lastSeen); put("can_long", if (c.canLong) 1 else 0); put("updated_at", c.updatedAt)
            put("deleted", if (c.deleted) 1 else 0); put("name_updated_at", c.nameUpdatedAt)
        }
        writableDatabase.insertWithOnConflict("machines", null, v, SQLiteDatabase.CONFLICT_REPLACE)
    }

    override fun machine(id: String): Machine? {
        if (id.isBlank()) return null
        readableDatabase.query("machines", arrayOf("id", "name", "platform", "app_version", "last_seen", "can_long", "updated_at", "deleted", "name_updated_at"), "id = ?", arrayOf(id), null, null, null, "1").use { c ->
            return if (c.moveToFirst()) readMachine(c) else null
        }
    }

    override fun allMachines(): List<Machine> {
        val out = mutableListOf<Machine>()
        readableDatabase.query("machines", arrayOf("id", "name", "platform", "app_version", "last_seen", "can_long", "updated_at", "deleted", "name_updated_at"), null, null, null, null, "updated_at DESC, id ASC").use { c ->
            while (c.moveToNext()) out.add(readMachine(c))
        }
        return out
    }

    override fun run(id: Long): RunRecord? {
        readableDatabase.query("run_queue", runCols, "id = ?", arrayOf(id.toString()), null, null, null).use { c ->
            return if (c.moveToFirst()) readRun(c) else null
        }
    }

    override fun activeRuns(): List<RunRecord> {
        val out = mutableListOf<RunRecord>()
        readableDatabase.query("run_queue", runCols, "status IN (?, ?) AND kind != ?", arrayOf(RunQueueStatus.QUEUED, RunQueueStatus.RUNNING, "video"), null, null, "started_at ASC, id ASC").use { c ->
            while (c.moveToNext()) out.add(readRun(c))
        }
        return out
    }

    override fun runs(limit: Int): List<RunRecord> {
        val out = mutableListOf<RunRecord>()
        readableDatabase.query("run_queue", runCols, null, null, null, null, "started_at DESC, id DESC", limit.toString()).use { c ->
            while (c.moveToNext()) out.add(readRun(c))
        }
        return out
    }

    override fun findActiveRun(botId: Long, prompt: String): RunRecord? {
        readableDatabase.query("run_queue", runCols, "bot_id = ? AND prompt = ? AND status IN (?, ?) AND kind != ?", arrayOf(botId.toString(), prompt, RunQueueStatus.QUEUED, RunQueueStatus.RUNNING, "video"), null, null, "id DESC", "1").use { c ->
            return if (c.moveToFirst()) readRun(c) else null
        }
    }

    override fun updateRunProgress(id: Long, step: Int, lastNote: String) {
        val v = ContentValues().apply {
            put("step", step); put("last_note", lastNote.take(300)); put("status", RunQueueStatus.RUNNING)
        }
        writableDatabase.update("run_queue", v, "id = ? AND status IN (?, ?)", arrayOf(id.toString(), RunQueueStatus.QUEUED, RunQueueStatus.RUNNING))
    }

    override fun finishRun(id: Long, status: String, result: String, finishedAt: Long, away: Boolean) {
        val v = ContentValues().apply {
            put("status", status); put("result", result.take(8000)); put("finished_at", finishedAt); put("away", if (away) 1 else 0)
        }
        writableDatabase.update("run_queue", v, "id = ?", arrayOf(id.toString()))
    }

    override fun setRunActionLog(id: Long, log: String) {
        try { writableDatabase.update("run_queue", ContentValues().apply { put("action_log", log.take(20000)) }, "id = ?", arrayOf(id.toString())) } catch (e: Exception) { }
    }

    override fun markRunNotified(id: Long) {
        writableDatabase.update("run_queue", ContentValues().apply { put("notified", 1) }, "id = ?", arrayOf(id.toString()))
    }

    override fun markRunDelivered(id: Long) {
        writableDatabase.update("run_queue", ContentValues().apply { put("delivered", 1) }, "id = ?", arrayOf(id.toString()))
    }

    override fun clearRuns() {
        writableDatabase.delete("run_queue", null, null)
    }

    fun resetInterruptedDelivery() {
        writableDatabase.execSQL("UPDATE run_queue SET delivered = 0 WHERE status = ?", arrayOf(RunQueueStatus.INTERRUPTED))
    }

    // ---------- Piece 76: proactive follow-ups ----------
    private fun createFollowUpTables(db: SQLiteDatabase) {
        db.execSQL("CREATE TABLE IF NOT EXISTS follow_ups (id INTEGER PRIMARY KEY AUTOINCREMENT, dedupe_key TEXT NOT NULL UNIQUE, type TEXT NOT NULL, bot_id INTEGER NOT NULL DEFAULT 1, bot_name TEXT NOT NULL DEFAULT 'Rook', source_id INTEGER NOT NULL DEFAULT 0, title TEXT NOT NULL DEFAULT '', next_step TEXT NOT NULL DEFAULT '', message TEXT NOT NULL DEFAULT '', status TEXT NOT NULL DEFAULT 'open', created_at INTEGER NOT NULL DEFAULT 0, started_at INTEGER NOT NULL DEFAULT 0, snoozed_until INTEGER NOT NULL DEFAULT 0, decided_at INTEGER NOT NULL DEFAULT 0, done_at INTEGER NOT NULL DEFAULT 0, dropped_at INTEGER NOT NULL DEFAULT 0, result_line TEXT NOT NULL DEFAULT '', chat TEXT NOT NULL DEFAULT 'Chat', action TEXT NOT NULL DEFAULT '', channel_id INTEGER NOT NULL DEFAULT 1)")
        db.execSQL("CREATE INDEX IF NOT EXISTS follow_ups_status ON follow_ups(status)")
        db.execSQL("CREATE TABLE IF NOT EXISTS follow_up_meta (key TEXT PRIMARY KEY, value TEXT NOT NULL)")
    }

    private fun readFollowUp(c: Cursor) = FollowUpRow(
        id = c.getLong(0), dedupeKey = c.getString(1), type = c.getString(2), botId = c.getLong(3), botName = c.getString(4),
        sourceId = c.getLong(5), title = c.getString(6), nextStep = c.getString(7), message = c.getString(8), status = c.getString(9),
        createdAt = c.getLong(10), startedAt = c.getLong(11), snoozedUntil = c.getLong(12), decidedAt = c.getLong(13),
        doneAt = c.getLong(14), droppedAt = c.getLong(15), resultLine = c.getString(16), chat = c.getString(17), action = c.getString(18),
        channelId = c.getLong(19)
    )

    private val followUpCols = arrayOf("id", "dedupe_key", "type", "bot_id", "bot_name", "source_id", "title", "next_step", "message", "status", "created_at", "started_at", "snoozed_until", "decided_at", "done_at", "dropped_at", "result_line", "chat", "action", "channel_id")

    override fun allFollowUps(): List<FollowUpRow> {
        val out = mutableListOf<FollowUpRow>()
        try {
            readableDatabase.query("follow_ups", followUpCols, null, null, null, null, "id ASC").use { c ->
                while (c.moveToNext()) out.add(readFollowUp(c))
            }
        } catch (e: Exception) { }
        return out
    }

    override fun insertFollowUp(row: FollowUpRow): FollowUpRow {
        val v = ContentValues().apply {
            put("dedupe_key", row.dedupeKey); put("type", row.type); put("bot_id", row.botId); put("bot_name", row.botName)
            put("source_id", row.sourceId); put("title", row.title.take(300)); put("next_step", row.nextStep.take(300))
            put("message", row.message.take(1000)); put("status", row.status); put("created_at", row.createdAt)
            put("started_at", row.startedAt); put("snoozed_until", row.snoozedUntil); put("decided_at", row.decidedAt)
            put("done_at", row.doneAt); put("dropped_at", row.droppedAt); put("result_line", row.resultLine.take(1000))
            put("chat", row.chat); put("action", row.action); put("channel_id", row.channelId.takeIf { it > 0L } ?: ChannelRules.DEFAULT_ID)
        }
        val id = try { writableDatabase.insertWithOnConflict("follow_ups", null, v, SQLiteDatabase.CONFLICT_IGNORE) } catch (e: Exception) { -1L }
        return if (id > 0L) row.copy(id = id) else row
    }

    override fun updateFollowUp(row: FollowUpRow): FollowUpRow? {
        val v = ContentValues().apply {
            put("status", row.status); put("snoozed_until", row.snoozedUntil); put("decided_at", row.decidedAt)
            put("done_at", row.doneAt); put("dropped_at", row.droppedAt); put("result_line", row.resultLine.take(1000))
        }
        writableDatabase.update("follow_ups", v, "id = ?", arrayOf(row.id.toString()))
        return row
    }

    override fun followUpSettings(): FollowUpSettings {
        var quiet = FollowUpRules.DEFAULT_QUIET_ENABLED
        var start = FollowUpRules.DEFAULT_QUIET_START
        var end = FollowUpRules.DEFAULT_QUIET_END
        try {
            readableDatabase.query("follow_up_meta", arrayOf("key", "value"), null, null, null, null, null).use { c ->
                while (c.moveToNext()) {
                    when (c.getString(0)) {
                        "quiet_enabled" -> quiet = c.getString(1) == "1"
                        "quiet_start" -> start = c.getString(1).toIntOrNull() ?: start
                        "quiet_end" -> end = c.getString(1).toIntOrNull() ?: end
                    }
                }
            }
        } catch (e: Exception) { }
        return FollowUpSettings(quiet, start, end, FollowUpRules.DAILY_MAX)
    }

    override fun saveFollowUpSettings(settings: FollowUpSettings) {
        try {
            val db = writableDatabase
            val vals = mapOf("quiet_enabled" to (if (settings.quietEnabled) "1" else "0"), "quiet_start" to settings.quietStart.toString(), "quiet_end" to settings.quietEnd.toString())
            for ((k, v) in vals) {
                db.execSQL("INSERT OR REPLACE INTO follow_up_meta (key, value) VALUES (?, ?)", arrayOf(k, v))
            }
        } catch (e: Exception) { }
    }

    fun followUpMessages(): List<FollowUpMessage> {
        val out = mutableListOf<FollowUpMessage>()
        try {
            readableDatabase.rawQuery("SELECT m.id, m.bot_id, COALESCE(b.name, 'Rook'), m.role, m.content, m.created_at FROM bot_messages m LEFT JOIN bots b ON b.id = m.bot_id ORDER BY m.created_at ASC, m.id ASC LIMIT 400", null).use { c ->
                while (c.moveToNext()) out.add(FollowUpMessage(c.getLong(0), c.getLong(1), c.getString(2), c.getString(3), c.getString(4), c.getLong(5)))
            }
        } catch (e: Exception) { }
        return out
    }

    // ---------- Piece 81: draft cards ----------

    private val draftCols = arrayOf("id", "bot_id", "session_id", "kind", "status", "target", "subject", "body", "action_json", "receipt", "hint", "raw", "created_at", "updated_at", "channel_id")

    private fun readDraftCard(c: Cursor): DraftCard = DraftCard(
        id = c.getString(0), botId = c.getLong(1), sessionId = c.getLong(2),
        kind = c.getString(3), status = c.getString(4), target = c.getString(5),
        subject = c.getString(6), body = c.getString(7), actionJson = c.getString(8),
        receipt = c.getString(9), hint = c.getString(10), raw = c.getString(11),
        createdAt = c.getLong(12), updatedAt = c.getLong(13), channelId = c.getLong(14)
    )

    fun saveDraftCard(card: DraftCard) {
        val v = ContentValues().apply {
            put("id", card.id); put("bot_id", card.botId); put("session_id", card.sessionId)
            put("kind", card.kind); put("status", card.status); put("target", card.target)
            put("subject", card.subject); put("body", card.body); put("action_json", card.actionJson)
            put("receipt", card.receipt); put("hint", card.hint); put("raw", card.raw)
            put("created_at", card.createdAt); put("updated_at", card.updatedAt); put("channel_id", card.channelId.takeIf { it > 0L } ?: ChannelRules.DEFAULT_ID)
        }
        writableDatabase.insertWithOnConflict("draft_cards", null, v, SQLiteDatabase.CONFLICT_REPLACE)
    }

    fun draftCard(id: String): DraftCard? {
        readableDatabase.query("draft_cards", draftCols, "id = ?", arrayOf(id), null, null, null, "1").use { c ->
            return if (c.moveToFirst()) readDraftCard(c) else null
        }
    }

    fun draftCardsFor(botId: Long, sessionId: Long, channelId: Long = ChannelRules.DEFAULT_ID): List<DraftCard> {
        val out = mutableListOf<DraftCard>()
        val where = if (sessionId > 0L) "bot_id = ? AND channel_id = ? AND session_id = ?" else "bot_id = ? AND channel_id = ?"
        val args = if (sessionId > 0L) arrayOf(botId.toString(), channelId.toString(), sessionId.toString()) else arrayOf(botId.toString(), channelId.toString())
        readableDatabase.query("draft_cards", draftCols, where, args, null, null, "created_at ASC, id ASC").use { c ->
            while (c.moveToNext()) out.add(readDraftCard(c))
        }
        return out
    }

    fun allDraftCards(): List<DraftCard> {
        val out = mutableListOf<DraftCard>()
        readableDatabase.query("draft_cards", draftCols, null, null, null, null, "created_at ASC, id ASC").use { c ->
            while (c.moveToNext()) out.add(readDraftCard(c))
        }
        return out
    }

    fun deleteDraftCard(id: String) {
        writableDatabase.delete("draft_cards", "id = ?", arrayOf(id))
    }

    fun latestSessionIdForBot(botId: Long, channelId: Long = ChannelRules.DEFAULT_ID): Long {
        readableDatabase.rawQuery("SELECT id FROM chat_sessions WHERE bot_id = ? AND channel_id = ? ORDER BY updated_at DESC, id DESC LIMIT 1", arrayOf(botId.toString(), channelId.toString())).use { c ->
            if (c.moveToFirst()) return c.getLong(0)
        }
        return 0L
    }

    fun ensureLatestSessionForBot(botId: Long, now: Long, channelId: Long = ChannelRules.DEFAULT_ID): Long {
        val existing = latestSessionIdForBot(botId, channelId)
        if (existing > 0L) return existing
        return createSessionInChannel(botId, channelId, "New chat", now)
    }

    companion object {
        private const val NAME = "fixer_memory.db"
        private const val VERSION = 38
    }
}
