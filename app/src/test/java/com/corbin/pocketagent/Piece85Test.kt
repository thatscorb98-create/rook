package com.corbin.pocketagent

import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNotNull
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test

/** Piece 85: channels, the memory fence between channels, migration rules and Abliterated. */
class Piece85Test {
    @Test fun channelRulesNameRecentAndPrompt() {
        assertEquals("A channel needs a name.", ChannelRules.validateName("", emptyList()))
        assertEquals("That name is reserved.", ChannelRules.validateName("Abliterated", emptyList()))
        val existing = listOf(Channel(1, "Main"), Channel(2, "Finances"))
        assertEquals("A channel with that name already exists.", ChannelRules.validateName("finances", existing, 3))
        assertEquals("", ChannelRules.validateName("Finances", existing, 2))
        val recent = ChannelRules.recentFirst(listOf(
            Channel(1, "Main", createdAt = 10),
            Channel(2, "Rook build", createdAt = 20, lastUsedAt = 50),
            Channel(3, "Court case", createdAt = 30, lastUsedAt = 80)
        ))
        assertEquals(listOf("Court case", "Rook build", "Main"), recent.map { it.name })
        val block = ChannelRules.promptBlock(Channel(3, "Court case", "Only the contract and hearing dates."))
        assertTrue(block.contains("About this channel (Court case): Only the contract and hearing dates."))
        assertTrue(block.contains("Facts from other channels stay hidden."))
        assertEquals(3L, ChannelRules.idFromEntry("channel:3"))
        assertNull(ChannelRules.idFromEntry("bot:3"))
    }

    @Test fun sameBotTwoChannelsKeepsMemoryAndChatsApart() {
        val backend = InMemoryBackend()
        val at = 1000L
        backend.addFactForChannel(1, 1, "Finance fact: savings account ends in 4411.", "chat", at)
        val courtId = backend.createChannel("Court case", "Only the contract and hearing dates.", at + 1)
        backend.addFactForChannel(1, courtId, "Court fact: hearing is on Tuesday.", "chat", at + 2)
        backend.addTaskForChannel(1, 1, "File the finance receipt", at + 3)
        backend.addTaskForChannel(1, courtId, "Prepare the court bundle", at + 4)

        val main = MemoryService(backend, clock = { at + 10 }, channelId = 1)
        val court = MemoryService(backend, clock = { at + 10 }, channelId = courtId)

        assertEquals(listOf("Finance fact: savings account ends in 4411."), main.recall("savings hearing court Tuesday"))
        assertEquals(listOf("Court fact: hearing is on Tuesday."), court.recall("savings hearing court Tuesday"))
        assertTrue(main.facts().none { it.text.contains("hearing") })
        assertTrue(court.facts().none { it.text.contains("savings") })
        assertTrue(main.recall("hearing").isEmpty())
        assertTrue(court.recall("savings").isEmpty())

        val mainPrompt = main.promptBlock("savings")
        val courtPrompt = court.promptBlock("hearing")
        assertTrue(mainPrompt.contains("savings account ends in 4411"))
        assertFalse(mainPrompt.contains("hearing is on Tuesday"))
        assertTrue(courtPrompt.contains("About this channel (Court case): Only the contract and hearing dates."))
        assertTrue(courtPrompt.contains("hearing is on Tuesday"))
        assertFalse(courtPrompt.contains("savings account"))

        assertFalse(court.deleteFact(main.facts().first().id))
        assertEquals(1, main.facts().size)

        val s1 = main.newSession()
        main.saveMessage("user", "finance message")
        val s2 = court.newSession()
        court.saveMessage("user", "court message")
        assertEquals(listOf("finance message"), main.recentMessages(10).map { it.content })
        assertEquals(listOf("court message"), court.recentMessages(10).map { it.content })
        assertTrue(main.sessions().none { it.id == s2 })
        assertTrue(court.sessions().none { it.id == s1 })
        assertEquals(courtId, backend.session(s2)?.channelId)
    }

    @Test fun addingChannelNextSessionStartsEmptyAndUsesAboutText() {
        val backend = InMemoryBackend()
        val svc = MemoryService(backend, clock = { 2000L }, channelId = 1)
        svc.remember("Main only fact")
        val id = backend.createChannel("Finances", "Track invoices and tax dates.", 2001L)
        svc.activeChannelId = id
        svc.activeSessionId = 0L
        assertTrue(svc.recall("Main only").isEmpty())
        assertEquals(0, svc.sessions().size)
        val prompt = svc.promptBlock("")
        assertTrue(prompt.contains("About this channel (Finances): Track invoices and tax dates."))
        assertFalse(prompt.contains("Main only fact"))
    }

    @Test fun abliteratedChannelsOffAndNothingLeaks() {
        val backend = InMemoryBackend()
        val normal = MemoryService(backend, clock = { 3000L }, channelId = 1)
        normal.remember("Secret normal fact")
        val ch = backend.createChannel("Court case", "Court only", 3001L)
        val off = MemoryService(backend, incognito = { true }, clock = { 3002L }, channelId = ch)
        assertTrue(off.facts().isEmpty())
        assertTrue(off.recall("Secret").isEmpty())
        assertTrue(off.promptBlock("Secret").isEmpty())
        assertTrue(off.remember("trying to leak").startsWith("Not saved"))
        assertTrue(off.openTasks().isEmpty())
        assertTrue(off.sessions().isEmpty())
        assertEquals("Channels are off in Abliterated mode. Nothing is read or written.", ChannelRules.ABL_OFF)
        assertNotNull(backend.channel(ch))
    }

    @Test fun phoneSchema37MigrationKeepsOldRowsAndMovesThemToMain() {
        val candidates = listOf(
            java.io.File("src/main/java/com/corbin/pocketagent/MemoryDb.kt"),
            java.io.File("app/src/main/java/com/corbin/pocketagent/MemoryDb.kt")
        )
        val source = candidates.firstOrNull { it.exists() }?.readText() ?: ""
        assertTrue(source.contains("private const val VERSION = 38"))
        assertTrue(source.contains("addChannelColumn(db, \"facts\")"))
        assertTrue(source.contains("addChannelColumn(db, \"tasks\")"))
        assertTrue(source.contains("addChannelColumn(db, \"chat_sessions\")"))
        assertTrue(source.contains("addChannelColumn(db, \"draft_cards\")"))
        assertTrue(source.contains("addChannelColumn(db, \"follow_ups\")"))
        assertTrue(source.contains("addChannelColumn(db, \"scheduled_jobs\")"))
        assertTrue(source.contains("addChannelColumn(db, \"job_results\")"))
        assertTrue(source.contains("addChannelColumn(db, \"routine_runs\")"))
        assertTrue(source.contains("INSERT OR IGNORE INTO channels (id, name, instructions, created_at, updated_at, last_used_at) VALUES (1, 'Main', '', ?, ?, 0)"))
        assertTrue(source.contains("UPDATE chat_sessions SET channel_id = 1 WHERE channel_id IS NULL OR channel_id = 0"))
        assertTrue(source.contains("UPDATE facts SET channel_id = 1 WHERE channel_id IS NULL OR channel_id = 0"))
        assertTrue(source.contains("UPDATE draft_cards SET channel_id = 1 WHERE channel_id IS NULL OR channel_id = 0"))
        assertFalse(source.contains("DROP TABLE facts"))
        assertFalse(source.contains("DROP TABLE chat_sessions"))
        assertFalse(source.contains("DELETE FROM chat_sessions"))
    }

    @Test fun channelPaletteRowsRespectRecentOrderAndAbliterated() {
        val channels = listOf(
            Channel(1, "Main", createdAt = 10),
            Channel(2, "Rook build", createdAt = 20, lastUsedAt = 50),
            Channel(3, "Court case", createdAt = 30, lastUsedAt = 80)
        )
        val items = CommandPaletteRules.buildItems(emptyList(), emptyList(), emptyList(), emptyList(), emptyList(), false, channels)
        val names = items.filter { it.section == CommandPaletteRules.SECTION_CHANNELS }.map { it.title }
        assertEquals(listOf("Court case", "Rook build", "Main"), names)
        assertTrue(items.any { it.id == "channel:3" })
        val off = CommandPaletteRules.buildItems(emptyList(), emptyList(), emptyList(), emptyList(), emptyList(), true, channels)
        assertTrue(off.none { it.id.startsWith("channel:") || it.section == CommandPaletteRules.SECTION_CHANNELS })
    }
}
