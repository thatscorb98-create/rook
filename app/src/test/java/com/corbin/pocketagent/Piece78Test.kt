package com.corbin.pocketagent

import kotlinx.coroutines.runBlocking
import org.json.JSONArray
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Test

/** Piece 78: Always allow approvals. Mirrors desktop/test/always-allow.test.js. */
class Piece78Test {
    private class RuleStore(private val raw: String = "") : AlwaysAllowStore {
        override fun alwaysAllowRaw(botId: Long): String = if (botId == 2L) raw else ""
    }

    private fun readReq(path: String, botId: Long = 2L, botName: String = "Two") = ApprovalRequest(
        tool = "read_file",
        action = "Read file: $path",
        target = "Laptop",
        detail = path,
        argsJson = org.json.JSONObject().put("path", path).toString(),
        botId = botId,
        botName = botName,
        chat = "Chat"
    )

    private fun gcalReq() = ApprovalRequest(
        tool = "gcal_create",
        action = "Create calendar event: Standup",
        target = "Google Calendar",
        detail = "Standup",
        argsJson = "{}",
        botId = 2L,
        botName = "Two"
    )

    private fun asks(raw: String, req: ApprovalRequest, incognito: Boolean = false): Boolean = runBlocking {
        var shown = false
        val gate = ApprovalGate(
            store = null,
            incognito = { incognito },
            alwaysAllowStore = RuleStore(raw),
            show = { _, _ -> shown = true; false }
        )
        val d = gate.decide(req)
        shown && !d.allowed
    }

    @Test fun narrowRuleMatchesSameBotToolAndScopeAndNothingWider() {
        val offer = AlwaysAllowRules.offerForRequest(readReq("/home/corbin/Documents/notes.txt"))
        assertTrue(offer != null)
        assertEquals("read_file", offer!!.tool)
        assertEquals("Documents", offer.scope)
        assertEquals("always allow Two to read files in Documents", AlwaysAllowRules.cardLine("Two", offer))
        assertEquals("Two can read Documents without asking now. Change that in Options.", AlwaysAllowRules.chatLine("Two", offer))
        assertEquals("Two can read files in Documents", AlwaysAllowRules.optionsLine("Two", offer))
        assertFalse(AlwaysAllowRules.cardLine("Two", offer).contains("read_file"))
        assertFalse(AlwaysAllowRules.chatLine("Two", offer).contains("read_file"))

        val raw = AlwaysAllowRules.addRule("", offer)
        assertTrue(AlwaysAllowRules.matches(raw, "read_file", "Read file: /home/corbin/Documents/a.txt", "Laptop", """{"path":"/home/corbin/Documents/a.txt"}"""))
        // Different tool or scope does not match.
        assertFalse(AlwaysAllowRules.matches(raw, "list_folder", "List folder: /home/corbin/Documents", "Laptop", """{"path":"/home/corbin/Documents"}"""))
        assertFalse(AlwaysAllowRules.matches(raw, "read_file", "Read file: /home/corbin/Downloads/a.txt", "Laptop", """{"path":"/home/corbin/Downloads/a.txt"}"""))
        // Different bot asks; same bot, same tool, same folder skips the card.
        assertTrue(asks(raw, readReq("/home/corbin/Documents/a.txt", botId = 3L, botName = "Three")))
        assertFalse(asks(raw, readReq("/home/corbin/Documents/a.txt", botId = 2L, botName = "Two")))
        // Calendar scope is per calendar, not one for both.
        val gcal = AlwaysAllowRules.offerForRequest(gcalReq())!!
        val calRaw = AlwaysAllowRules.addRule("", gcal)
        assertTrue(AlwaysAllowRules.matches(calRaw, "gcal_create", "Create calendar event", "Google Calendar", "{}"))
        assertFalse(AlwaysAllowRules.matches(calRaw, "calendar_create", "Create calendar event", "Phone calendar", "{}"))
    }

    @Test fun everyNeverKindStillAsksWithARulePresent() {
        val raw = JSONArray().put("read_file|documents").toString()
        for (tool in AlwaysAllowRules.NEVER_TOOLS) {
            assertTrue("$tool must be never", AlwaysAllowRules.isNever(tool))
            assertFalse("$tool must not match a rule", AlwaysAllowRules.matches(raw, tool, tool, "Everything", "{}"))
            val req = ApprovalRequest(tool, "Do $tool", "Target", "Detail", "{}", 2L, "Two")
            assertTrue("$tool must still ask", asks(raw, req))
            assertTrue("$tool must still ask even with a forged stored rule", asks(JSONArray().put("$tool|everything").toString(), req))
        }
    }

    @Test fun sendDeleteAndPayStillAskWithAValidRule() {
        val raw = AlwaysAllowRules.addRule("", AlwaysAllowRules.offerForRequest(readReq("/home/corbin/Documents/a.txt"))!!)
        val gmail = ApprovalRequest("gmail_send", "Send email to ada@example.com", "Gmail", "Hello", "{}", 2L, "Two")
        val del = ApprovalRequest("delete_task", "Delete task: invoices", "Tasks", "", "{}", 2L, "Two")
        val pay = ApprovalRequest("request_payment", "Pay $40 for tea", "https://example.com", "Amount: $40", "{}", 2L, "Two")
        val web = ApprovalRequest("web_action", "Click Pay", "Shop", "", "{}", 2L, "Two")
        for (req in listOf(gmail, del, pay, web)) assertTrue(req.tool + " must ask", asks(raw, req))
    }

    @Test fun abliteratedKeepsNoRulesAndShowsNone() {
        val raw = AlwaysAllowRules.addRule("", AlwaysAllowRules.offerForRequest(readReq("/home/corbin/Documents/a.txt"))!!)
        assertTrue(asks(raw, readReq("/home/corbin/Documents/a.txt"), incognito = true))
        assertEquals("[]", AlwaysAllowRules.encode(listOf(AlwaysAllowRule("gmail_send", "Everything", "send", "send"))))
        val main = java.io.File("src/main/java/com/corbin/pocketagent/MainActivity.kt").readText()
        assertTrue(main.contains("if (always && !store.isIncognito())"))
        assertTrue(main.contains("if (store.isIncognito()) null else AlwaysAllowRules.offerForRequest(req)"))
        val chat = java.io.File("src/main/java/com/corbin/pocketagent/ChatAdapter.kt").readText()
        assertTrue(chat.contains("!palette.showIncognitoBadge"))
        val options = java.io.File("src/main/java/com/corbin/pocketagent/OptionsActivity.kt").readText()
        assertTrue(options.contains("AlwaysAllowRules.ABL_OFF_BODY"))
    }

    @Test fun rulesSurviveRestartAndSchemaBump() {
        val offer = AlwaysAllowRules.offerForRequest(gcalReq())!!
        val saved = AlwaysAllowRules.addRule("", offer)
        // Simulates a restart: only the stored string survives; parse rebuilds the readable rule.
        val reloaded = AlwaysAllowRules.parse(saved)
        assertEquals(1, reloaded.size)
        assertEquals("gcal_create", reloaded[0].tool)
        assertEquals("Google Calendar", reloaded[0].scope)
        assertTrue(AlwaysAllowRules.matches(saved, "gcal_create", "Create calendar event", "Google Calendar", "{}"))
        assertEquals(saved, AlwaysAllowRules.addRule(saved, offer))
        assertEquals("[]", AlwaysAllowRules.removeRule(saved, offer.key))

        val db = java.io.File("src/main/java/com/corbin/pocketagent/MemoryDb.kt").readText()
        assertTrue(db.contains("VERSION = 34"))
        assertTrue(db.contains("always_allow TEXT NOT NULL DEFAULT ''"))
        assertTrue(db.contains("oldVersion in 4 until 31"))
        assertTrue(db.contains("addAlwaysAllowRule"))
        assertTrue(db.contains("removeAlwaysAllowRule"))
        assertTrue(db.contains("clearAlwaysAllowRules"))
        val bots = java.io.File("src/main/java/com/corbin/pocketagent/Bots.kt").readText()
        assertTrue(bots.contains("val alwaysAllow: String = \"\""))
        val sync = java.io.File("src/main/java/com/corbin/pocketagent/Sync.kt").readText()
        assertTrue(sync.contains("alwaysAllow"))
        val options = java.io.File("src/main/java/com/corbin/pocketagent/OptionsActivity.kt").readText()
        assertTrue(options.contains("bot_always_allowed"))
        assertTrue(options.contains("always_remove_"))
        assertTrue(options.contains("always_clear_all"))
        val gradle = java.io.File("build.gradle.kts").takeIf { it.exists() }?.readText() ?: java.io.File("app/build.gradle.kts").readText()
        assertTrue(gradle.contains("versionCode = 102"))
        assertTrue(gradle.contains("versionName = \"1.77.0\""))
    }
}
