package com.corbin.pocketagent

import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Test

/** Piece 77: bots as coworkers. Read-only peer lookup rules. Mirrors desktop/test/bot-peer.test.js. */
class Piece77Test {
    private val now = 1_798_000_000_000L
    private val hour = 60L * 60L * 1000L

    private class FakeStore(
        val botRows: List<Bot>,
        val runRows: List<RunRecord> = emptyList(),
        val approvalRows: List<ApprovalRecord> = emptyList()
    ) : BotPeerStore {
        override fun peerBots(): List<Bot> = botRows
        override fun peerRuns(): List<RunRecord> = runRows
        override fun peerApprovals(): List<ApprovalRecord> = approvalRows
    }

    private fun bot(id: Long, name: String, job: String = "Helps with tasks", hidden: Boolean = false, archived: Boolean = false, peerOpen: Boolean = true) =
        Bot(id = id, name = name, job = job, color = "blue", archived = archived, createdAt = now - 5 * hour, hidden = hidden, peerOpen = peerOpen)

    private fun run(
        id: Long, botId: Long, name: String, prompt: String, status: String, result: String = "",
        step: Int = 1, lastNote: String = "", startedAt: Long = now - hour, finishedAt: Long = 0L
    ) = RunRecord(id, botId, name, prompt, startedAt, step, lastNote, status, result, finishedAt, false, false, false, "chat")

    private fun controller(store: BotPeerStore, incognito: Boolean = false) = BotPeerController(store, incognito = { incognito })

    @Test fun listShowsOnlyOwnVisibleBotsWithStateAndShortLine() {
        val store = FakeStore(
            botRows = listOf(
                bot(1, "Rook"),
                bot(2, "Scout"),
                bot(5, "Two"),
                bot(6, "Three"),
                bot(7, "Quiet", hidden = true),
                bot(8, "Gone", archived = true),
                bot(9, "Shut", peerOpen = false)
            ),
            runRows = listOf(
                run(1, 5, "Two", "Check the shop hours", RunQueueStatus.RUNNING, step = 4, lastNote = "checking the shop hours"),
                run(2, 6, "Three", "Find bike shops in Denver", RunQueueStatus.DONE, result = "Found 12 shops in Denver with weekend hours.", finishedAt = now - 10 * 60 * 1000L)
            ),
            approvalRows = listOf(
                ApprovalRecord(1, "Send the venue invoice", "billing@example.com", "", "waiting", now - 2 * hour, 0L, botId = 2, botName = "Scout")
            )
        )
        val out = controller(store).list(1)
        assertTrue(out.ok)
        assertTrue(out.text.contains("Two — Working"))
        assertTrue(out.text.contains("step 4, checking the shop hours"))
        assertTrue(out.text.contains("Three — Idle"))
        assertTrue(out.text.contains("Found 12 shops"))
        assertTrue(out.text.contains("Scout — Waiting for you"))
        assertTrue(out.text.contains("Send the venue invoice"))
        assertFalse(out.text.contains("Quiet"))
        assertFalse(out.text.contains("Gone"))
        assertFalse(out.text.contains("Shut"))
    }

    @Test fun ownBotsOnlyAndSelfIsNotAThisBotTarget() {
        val store = FakeStore(botRows = listOf(bot(1, "Rook"), bot(5, "Two")))
        val c = controller(store)
        val self = c.read(1, "Rook")
        assertFalse(self.ok)
        assertTrue(self.text.contains("That's me"))
        val missing = c.read(1, "Nobody")
        assertFalse(missing.ok)
        assertTrue(missing.text.contains("can't see"))
    }

    @Test fun switchOffBlocksBothListAndRead() {
        val store = FakeStore(botRows = listOf(bot(1, "Rook"), bot(6, "Three", peerOpen = false)), runRows = listOf(
            run(1, 6, "Three", "Find bike shops", RunQueueStatus.DONE, result = "Found 12 shops", finishedAt = now - hour)
        ))
        val c = controller(store)
        val list = c.list(1)
        assertTrue(list.ok)
        assertFalse(list.text.contains("Three"))
        val read = c.read(1, "Three")
        assertFalse(read.ok)
        assertTrue(read.text.contains("kept out of reach"))
        assertFalse(read.text.contains("12 shops"))
    }

    @Test fun hiddenBotsStayHiddenOnRead() {
        val store = FakeStore(botRows = listOf(bot(1, "Rook"), bot(7, "Quiet", hidden = true)), runRows = listOf(
            run(1, 7, "Quiet", "Secret job", RunQueueStatus.DONE, result = "Secret result", finishedAt = now - hour)
        ))
        val read = controller(store).read(1, "Quiet")
        assertFalse(read.ok)
        assertTrue(read.text.contains("can't see"))
        assertFalse(read.text.contains("Secret"))
    }

    @Test fun abliteratedBlocksEverything() {
        val store = FakeStore(botRows = listOf(bot(1, "Rook"), bot(5, "Two")), runRows = listOf(
            run(1, 5, "Two", "Check the shop hours", RunQueueStatus.RUNNING, step = 4, lastNote = "checking the shop hours")
        ))
        val c = controller(store, incognito = true)
        val list = c.list(1)
        assertFalse(list.ok)
        assertTrue(list.text.contains("Abliterated"))
        assertFalse(list.text.contains("Two"))
        val read = c.read(1, "Two")
        assertFalse(read.ok)
        assertTrue(read.text.contains("Abliterated"))
        assertFalse(read.text.contains("shop hours"))
    }

    @Test fun busyBotReturnsCurrentStateWithoutHanging() {
        val store = FakeStore(botRows = listOf(bot(1, "Rook"), bot(5, "Two")), runRows = listOf(
            run(1, 5, "Two", "Check the shop hours", RunQueueStatus.RUNNING, step = 4, lastNote = "checking the shop hours")
        ))
        val started = System.currentTimeMillis()
        val out = controller(store).read(1, "Two")
        val elapsed = System.currentTimeMillis() - started
        assertTrue(out.ok)
        assertTrue(elapsed < 500)
        assertTrue(out.text.contains("Two is still checking the shop hours"))
        assertTrue(out.text.contains("step 4"))
        assertTrue(out.text.contains("Goal: Check the shop hours"))
        assertTrue(out.text.contains("What it found so far: checking the shop hours"))
        assertFalse(out.text.contains("waiting"))
    }

    @Test fun waitingBotDoesNotAnswerForHim() {
        val store = FakeStore(
            botRows = listOf(bot(1, "Rook"), bot(2, "Scout")),
            runRows = listOf(run(1, 2, "Scout", "Send the venue invoice", RunQueueStatus.DONE, result = "Invoice sent and total is 400.", finishedAt = now - hour)),
            approvalRows = listOf(ApprovalRecord(1, "Send the venue invoice", "billing@example.com", "", "waiting", now - 2 * hour, 0L, botId = 2, botName = "Scout"))
        )
        val out = controller(store).read(1, "Scout")
        assertTrue(out.ok)
        assertTrue(out.text.contains("Scout is waiting for you"))
        assertTrue(out.text.contains("I won't answer for it"))
        assertFalse(out.text.contains("Invoice sent"))
        assertFalse(out.text.contains("total is 400"))
    }

    @Test fun finishedBotReportsFoundInPersonVoice() {
        val store = FakeStore(
            botRows = listOf(bot(1, "Rook"), bot(6, "Three")),
            runRows = listOf(run(1, 6, "Three", "Find bike shops in Denver", RunQueueStatus.DONE, result = "Found 12 shops in Denver with repairs and weekend hours.", finishedAt = now - hour))
        )
        val out = controller(store).read(1, "Three")
        assertTrue(out.ok)
        assertTrue(out.text.contains("Three finished and found 12 shops"))
        assertTrue(out.text.contains("here is the short version"))
        assertTrue(out.text.contains("Goal: Find bike shops in Denver"))
    }

    @Test fun noRawToolNamePathOrJsonInReply() {
        val store = FakeStore(
            botRows = listOf(bot(1, "Rook"), bot(6, "Three")),
            runRows = listOf(run(
                1, 6, "Three", "Read the plan at /tmp/secret/plan.json", RunQueueStatus.DONE,
                result = "read_file({\"path\":\"/tmp/secret/plan.json\"}) found 12 shops in {\"count\":12, \"parks\":true}",
                finishedAt = now - hour
            ))
        )
        val out = controller(store).read(1, "Three")
        assertTrue(out.ok)
        val low = out.text.lowercase()
        assertFalse(low.contains("peer_bot"))
        assertFalse(low.contains("read_file"))
        assertFalse(low.contains("/tmp"))
        assertFalse(low.contains(".json"))
        assertFalse(out.text.contains("{"))
        assertFalse(out.text.contains("}"))
        assertFalse(out.text.contains("_"))
        val cleaned = BotPeerRules.cleanText("open_url then read_file /tmp/a/b.txt {\"x\":1} payload_value")
        assertFalse(cleaned.contains("open_url"))
        assertFalse(cleaned.contains("read_file"))
        assertFalse(cleaned.contains("/tmp"))
        assertFalse(cleaned.contains("{"))
        assertFalse(cleaned.contains("_"))
    }

    @Test fun filesAreWiredForPiece77() {
        val db = java.io.File("src/main/java/com/corbin/pocketagent/MemoryDb.kt").readText()
        assertTrue(db.contains("VERSION = 36"))
        assertTrue(db.contains("peer_open INTEGER NOT NULL DEFAULT 1"))
        val tools = java.io.File("src/main/java/com/corbin/pocketagent/Tools.kt").readText()
        assertTrue(tools.contains("\"peer_bot\""))
        val options = java.io.File("src/main/java/com/corbin/pocketagent/OptionsActivity.kt").readText()
        assertTrue(options.contains("bot_peer_open"))
        assertTrue(options.contains("peerOpen = peerOpen"))
        val agent = java.io.File("src/main/java/com/corbin/pocketagent/Agent.kt").readText()
        assertTrue(agent.contains("peer_bot"))
        assertTrue(agent.contains("Coworker bots are off"))
    }
}
