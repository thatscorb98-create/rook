package com.corbin.pocketagent

import android.content.Context
import android.graphics.Bitmap
import android.graphics.Canvas
import android.graphics.Color
import android.graphics.Paint
import android.os.Environment
import org.json.JSONArray
import org.json.JSONObject
import java.io.File

/**
 * Piece 75: local emulator proof data only.
 * Runs only in builds with MOCK_BASE_URL set (the manual phone-proof workflow) and only once.
 * Production release builds leave MOCK_BASE_URL empty, so this object does nothing there.
 */
object ProofSeed {
    private const val PREFS = "rook_proof_seed"

    fun maybeSeed(context: Context, db: MemoryDb) {
        if (BuildConfig.MOCK_BASE_URL.isBlank()) return
        val prefs = context.getSharedPreferences(PREFS, Context.MODE_PRIVATE)
        if (prefs.getBoolean("seeded", false)) { keepLiveRun(db); return }
        prefs.edit().putBoolean("seeded", true).apply()

        val now = System.currentTimeMillis()
        val day = 24L * 60L * 60L * 1000L

        // Bots in every sidebar section, with one pinned and one hidden bot.
        val scout = db.addBot("Scout", "Plans my day and tracks errands", "blue", now - 30 * day, instructions = "Keep plans short and clear.")
        val writer = db.addBot("Writer", "Drafts emails and posts", "purple", now - 25 * day, instructions = "Write in plain words.", allowedModels = "none")
        val runner = db.addBot("Errand runner", "Books tables and checks prices", "green", now - 20 * day)
        // Piece 77 proof peers: Two is working now, Three finished a real list.
        val two = db.addBot("Two", "Checks shop hours and local facts", "teal", now - 15 * day)
        val three = db.addBot("Three", "Finds shops and writes the short list", "amber", now - 14 * day, allowedModels = "proof-alt")
        db.setLead(BotRules.ROOK_ID)
        db.setBotOrg(BotRules.ROOK_ID, section = "Daily", pinned = true, order = 0)
        db.setBotOrg(scout, section = "Daily", pinned = false, order = 1)
        db.setBotOrg(writer, section = "Work", pinned = true, order = 0)
        db.setBotOrg(two, section = "Work", pinned = false, order = 1)
        db.setBotOrg(three, section = "Work", pinned = false, order = 2)
        db.setBotOrg(runner, section = "Team", pinned = false, hidden = true, order = 0)

        // Bot memory and skills stay across chats.
        db.addFactFor(BotRules.ROOK_ID, "Prefers a short plan for the morning.", "chat", now - 5 * day)
        db.addSkill(BotRules.ROOK_ID, "Morning plan", "When Corbin asks for his plan for the day", "1. Check open tasks.\n2. Pick the top three.\n3. Keep each line short.", now - 4 * day)
        db.addSkill(scout, "Errand sweep", "When Corbin lists weekend errands", "1. Group errands by shop.\n2. Put the closest stops together.\n3. Add a time for each stop.", now - 3 * day)

        // Five named chats across Today, Yesterday, This week and Older.
        seedSession(db, BotRules.ROOK_ID, "Denver bike shops", now - 5 * 60 * 1000L, 0, listOf(
            "user" to "Find bike shops in Denver",
            "assistant" to "Here are three bike shops near downtown Denver: Denver Bicycle Cafe, Campus Cycles and Bikes Together. All three do repairs and sit near a bike path."
        ))
        seedSession(db, BotRules.ROOK_ID, "Morning plan", now - day - 2 * 60 * 60 * 1000L, 1, listOf(
            "user" to "What does my morning look like?",
            "assistant" to "You have one call at 9:00 and a free hour after lunch. I moved the errand to the afternoon."
        ))
        seedSession(db, scout, "Weekend errands", now - 3 * day, 0, listOf(
            "user" to "Plan my weekend errands",
            "assistant" to "First the pharmacy on 8th, then the grocery run, then the hardware store. All three are on the same side of town."
        ))
        seedSession(db, writer, "Email to the landlord", now - 10 * day, 0, listOf(
            "user" to "Draft an email to my landlord about the sink",
            "assistant" to "Draft: Hi, the kitchen sink is leaking under the cabinet. Could you send someone this week? Thanks, Corbin."
        ))
        seedSession(db, runner, "Tennis shoes under \$80", now - 20 * day, 2, listOf(
            "user" to "Find tennis shoes under \$80",
            "assistant" to "Two shops list court shoes under \$80 this week. The white pair at the second shop has your size in stock."
        ))

        // One saved team with a finished run and chat history.
        val rules = TeamAdminRules.defaultRules().toString()
        val teamId = db.addTeam("Launch crew", listOf(BotRules.ROOK_ID, scout, writer), BotRules.ROOK_ID, rules, "", now - 2 * day)
        val table = JSONArray().put(JSONObject().put("bot", "Scout").put("step", "collect shops").put("result", "4 shops found"))
            .put(JSONObject().put("bot", "Writer").put("step", "write shortlist").put("result", "3 lines drafted")).toString()
        db.addTeamRun(TeamRunRow(teamId = teamId, goal = "Plan a short launch for the bike shop list", result = "Scout found four shops and Writer made a short list. Rook chose the top three with a time for each.", tableJson = table, tokens = "1,240", cost = "\$0.00", status = "done", startedAt = now - day, finishedAt = now - day + 20_000L))
        db.addTeamMessage(teamId, 0L, "You", "blue", "Plan a short launch for the bike shop list", true, now - day - 1000L)
        db.addTeamMessage(teamId, scout, "Scout", "blue", "I found four bike shops near downtown with repairs and a bike path.", false, now - day + 2000L)
        db.addTeamMessage(teamId, writer, "Writer", "purple", "I wrote three short lines, one per shop.", false, now - day + 5000L)
        db.addTeamMessage(teamId, BotRules.ROOK_ID, "Rook", "blue", "Here is the short list. Start with Denver Bicycle Cafe at 9:00, then Campus Cycles at 10:30.", false, now - day + 9000L)

        // One waiting approval and one older waiting approval in another chat.
        val payload = JSONObject().put("action", "Send email to Scout").put("target", "scout@example.com")
            .put("detail", "Subject: Weekend plan. Body: Here are the three shops for Saturday.").put("tool", "").put("args", JSONObject()).toString()
        db.addApprovalFull("Send email to Scout", "scout@example.com", payload, now - 12 * 60 * 1000L, BotRules.ROOK_ID, "Rook", "Denver bike shops", "medium")

        // Vault entry, unlocked for the proof walk with a local PIN.
        try {
            VaultPinStore(context).set("246813")
            VaultSession.unlock()
            VaultPrefs.setLockOnClose(context, false)
            VaultStore(db).addEntry("Example login", "example.com", "https://example.com", "corbin@example.com", "not-a-real-secret", "Proof login", now - 6 * day, BotRules.ROOK_ID, "login")
        } catch (e: Exception) { }

        // Library with a real local picture and a document row.
        try {
            val dir = context.getExternalFilesDir(Environment.DIRECTORY_DOCUMENTS) ?: File(context.filesDir, "documents")
            dir.mkdirs()
            val img = File(dir, "proof-bike-route.png")
            val bmp = Bitmap.createBitmap(640, 360, Bitmap.Config.ARGB_8888)
            val c = Canvas(bmp)
            c.drawColor(Color.rgb(10, 22, 42))
            val p = Paint(Paint.ANTI_ALIAS_FLAG)
            p.color = Color.rgb(64, 156, 255); p.strokeWidth = 10f; p.style = Paint.Style.STROKE
            c.drawLine(40f, 300f, 200f, 180f, p); c.drawLine(200f, 180f, 380f, 230f, p); c.drawLine(380f, 230f, 600f, 70f, p)
            p.style = Paint.Style.FILL; p.color = Color.rgb(235, 244, 255)
            for (pt in listOf(40f to 300f, 200f to 180f, 380f to 230f, 600f to 70f)) c.drawCircle(pt.first, pt.second, 16f, p)
            img.outputStream().use { bmp.compress(Bitmap.CompressFormat.PNG, 95, it) }
            bmp.recycle()
            db.addLibrary(BotRules.ROOK_ID, LibraryRules.IMAGE, "Bike route map", "proof-bike-route.png", "A simple route between three shops", now - 3 * 60 * 60 * 1000L, "proof", img.length(), "image/png", "Denver bike shops", "Find bike shops in Denver")
        } catch (e: Exception) { }
        try {
            db.addLibrary(BotRules.ROOK_ID, LibraryRules.DOC, "Morning plan notes", "morning-plan.txt", "Top three tasks for today", now - day, "proof", 42L, "text/plain", "Morning plan", "What does my morning look like?")
            File(context.getExternalFilesDir(Environment.DIRECTORY_DOCUMENTS) ?: File(context.filesDir, "documents"), "morning-plan.txt").writeText("1. Call at 9:00\n2. Errand at 2:00\n3. Walk at 5:00\n")
        } catch (e: Exception) { }

        // The daily Local Reach Workshop auto-run is turned off for the proof walk so it does not
        // open a background failure in the middle of chat shots.
        try {
            val store = LrwStore(File(context.filesDir, "lrw"), incognito = { false }, mirror = db)
            val ws = store.load()
            val sched = ws.optJSONObject("schedule") ?: JSONObject().also { ws.put("schedule", it) }
            sched.put("enabled", false)
            store.save(ws)
        } catch (e: Exception) { }

        // Piece 76: real source records for proactive follow-ups (never invented).
        // Earliest real event first so the daily cap of 3 keeps three across three bots and blocks the fourth.
        try {
            db.addMessageFor(writer, "assistant", "Draft: Hi Sam, here is the short update you asked for. I can send it today.", now - 6 * 60 * 60 * 1000L)
            db.addMessageFor(writer, "user", "yes send it", now - 5 * 60 * 60 * 1000L)
            val failedRun = db.addRun(BotRules.ROOK_ID, "Rook", "Book a table at the Italian place", "chat", now - 2 * 60 * 60 * 1000L)
            db.finishRun(failedRun, RunQueueStatus.FAILED, "the booking page timed out", now - 2 * 60 * 60 * 1000L, false)
            // Piece 77: real run rows for peer reads. Two is busy now; Three finished with a real short result.
            val twoRun = db.addRun(two, "Two", "Check the shop hours", "chat", now - 4 * 60 * 1000L)
            db.updateRunProgress(twoRun, 4, "checking the shop hours")
            val threeRun = db.addRun(three, "Three", "Find bike shops in Denver", "chat", now - 45 * 60 * 1000L)
            db.finishRun(threeRun, RunQueueStatus.DONE, "Found 12 shops in Denver with repairs and weekend hours.", now - 30 * 60 * 1000L, false)
            val payload2 = JSONObject().put("action", "Send the venue invoice").put("target", "billing@example.com")
                .put("detail", "Subject: Venue invoice. Body: Please find the invoice attached.").put("tool", "").put("args", JSONObject()).toString()
            db.addApprovalFull("Send the venue invoice", "billing@example.com", payload2, now - 2 * 60 * 60 * 1000L, scout, "Scout", "Weekend errands", "medium")
            val alarms = PrefsAlarmStore(context).loadAll().toMutableList()
            val nextId = (alarms.maxOfOrNull { it.id } ?: 0L) + 1L
            alarms.add(AlarmItem(id = nextId, type = "reminder", label = "Call the dentist", kind = "once", fireAt = now - 90 * 60 * 1000L, enabled = false, createdAt = now - 2 * 60 * 60 * 1000L, lastRangAt = now - 90 * 60 * 1000L, botId = runner, botName = "Errand runner"))
            PrefsAlarmStore(context).saveAll(alarms)
        } catch (e: Exception) { }

        // Marketplace history: one added and one shared pack.
        try {
            val store = MarketplaceStore(context)
            store.recordAdded("bot", "Scout", "gallery", listOf("Scout"), now - 20 * day)
            store.recordShared("bot", "Writer", "writer.rookbot", 1, "")
        } catch (e: Exception) { }
        // Piece 79 phone proof: two real Gmail accounts and two Drive accounts in the synced account list.
        // Signed-in flags are overlaid from this device's real tokens, so the proof shows them as not signed in here.
        try {
            var st = ConnectorAccounts.emptyState()
            st = ConnectorAccounts.addAccount(st, "gmail", "thatscorb98", "thatscorb98@gmail.com", false, idIn = "gmail:thatscorb98@gmail.com", now = now - 3000L).second
            st = ConnectorAccounts.addAccount(st, "gmail", "corbinjs98", "corbinjs98@gmail.com", false, idIn = "gmail:corbinjs98@gmail.com", now = now - 2000L).second
            st = ConnectorAccounts.addAccount(st, "drive", "thatscorb98", "thatscorb98@gmail.com", false, idIn = "drive:thatscorb98@gmail.com", now = now - 3000L).second
            st = ConnectorAccounts.addAccount(st, "drive", "corbinjs98", "corbinjs98@gmail.com", false, idIn = "drive:corbinjs98@gmail.com", now = now - 2000L).second
            db.saveConnectorAccountsRaw(ConnectorAccounts.encode(st))
        } catch (e: Exception) { }
        keepLiveRun(db)
    }

    /** Proof builds only: keep the seeded live run for Two after process-start recovery. */
    fun keepLiveRun(db: MemoryDb) {
        if (BuildConfig.MOCK_BASE_URL.isBlank()) return
        val ctx = JobApp.context ?: return
        val now = System.currentTimeMillis()
        try { MachineRuntime.local(ctx, db, now) } catch (e: Exception) { }
        // Piece 82 proof: one real-looking job assigned to the scripted laptop peer. It stops when that peer's heartbeat goes stale.
        try {
            if (db.runs(100).none { it.prompt == "Read the local files on the laptop" }) {
                db.addRunAssigned(BotRules.ROOK_ID, "Rook", "Read the local files on the laptop", "proof-laptop", now - 60_000L,
                    "laptop-corbin", "Corbin laptop", "laptop-corbin",
                    "Corbin laptop was picked because this job needs local files.", RunQueueStatus.RUNNING)
            }
        } catch (e: Exception) { }
        val two = db.bots().firstOrNull { it.name == "Two" } ?: return
        if (db.findActiveRun(two.id, "Check the shop hours") != null) return
        val id = db.addRun(two.id, "Two", "Check the shop hours", "chat", now)
        db.updateRunProgress(id, 4, "checking the shop hours")
    }

    private fun seedSession(db: MemoryDb, botId: Long, title: String, at: Long, unread: Int, lines: List<Pair<String, String>>) {
        val id = db.createSession(botId, title, at)
        var t = at - lines.size * 1000L
        for ((role, text) in lines) {
            db.addMessageForSession(botId, id, role, text, t)
            t += 1000L
        }
        db.renameSession(id, title, at)
        db.markSessionUnread(id, unread, at)
    }
}
