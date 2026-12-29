package com.corbin.pocketagent

import java.text.SimpleDateFormat
import java.util.Date
import java.util.Locale
import org.json.JSONObject

data class Fact(val id: Long, val text: String, val learnedAt: Long, val source: String, val channelId: Long = ChannelRules.DEFAULT_ID)
data class TaskItem(val id: Long, val text: String, val status: String, val done: String, val updatedAt: Long, val channelId: Long = ChannelRules.DEFAULT_ID)
data class Note(val id: Long, val text: String, val createdAt: Long)

object TaskStatus {
    const val OPEN = "open"
    const val WORKING = "working"
    const val DONE = "done"
    const val FAILED = "failed"
    fun isOpen(s: String) = s == OPEN || s == WORKING
}

/** Storage behind the memory. The app uses SQLite on the phone; tests use the in-memory version. */
interface MemoryBackend {
    fun addFact(text: String, source: String, at: Long): Long
    fun facts(): List<Fact> // newest first
    fun deleteFact(id: Long)
    fun addTask(text: String, at: Long): Long
    fun openTasks(): List<TaskItem> // newest first
    fun updateTask(id: Long, status: String, done: String, at: Long)
    fun addMessage(role: String, content: String, at: Long)
    fun recentMessages(limit: Int): List<ChatMessage> // oldest first
    fun addNote(text: String, at: Long)
    fun notes(): List<Note> // newest first

    // Per-bot shelf. Defaults keep the old single-shelf behaviour for in-memory tests.
    fun addFactFor(botId: Long, text: String, source: String, at: Long): Long = addFact(text, source, at)
    fun factsFor(botId: Long): List<Fact> = facts()
    fun addTaskFor(botId: Long, text: String, at: Long): Long = addTask(text, at)
    fun openTasksFor(botId: Long): List<TaskItem> = openTasks()
    fun addMessageFor(botId: Long, role: String, content: String, at: Long) = addMessage(role, content, at)
    fun addMessageForSession(botId: Long, sessionId: Long, role: String, content: String, at: Long) = addMessageFor(botId, role, content, at)
    fun recentMessagesFor(botId: Long, limit: Int): List<ChatMessage> = recentMessages(limit)
    fun recentMessagesInSession(sessionId: Long, limit: Int): List<ChatMessage> = emptyList()

    // Piece 85: channels. Defaults keep older fakes working with one Main channel.
    fun channels(): List<Channel> = listOf(Channel(ChannelRules.DEFAULT_ID, ChannelRules.DEFAULT_NAME))
    fun channel(id: Long): Channel? = channels().firstOrNull { it.id == id }
    fun ensureDefaultChannel(at: Long): Long = ChannelRules.DEFAULT_ID
    fun createChannel(name: String, instructions: String, at: Long): Long = ChannelRules.DEFAULT_ID
    fun updateChannel(id: Long, name: String, instructions: String, at: Long): Boolean = false
    fun touchChannel(id: Long, at: Long) {}
    fun addFactForChannel(botId: Long, channelId: Long, text: String, source: String, at: Long): Long = addFactFor(botId, text, source, at)
    fun factsForChannel(botId: Long, channelId: Long): List<Fact> = factsFor(botId)
    fun addTaskForChannel(botId: Long, channelId: Long, text: String, at: Long): Long = addTaskFor(botId, text, at)
    fun openTasksForChannel(botId: Long, channelId: Long): List<TaskItem> = openTasksFor(botId)
    fun sessionsInChannel(channelId: Long, includeHidden: Boolean = false): List<ChatSession> = sessions(includeHidden)
    fun ensureSessionInChannel(botId: Long, channelId: Long, at: Long): Long = ensureSession(botId, at)
    fun createSessionInChannel(botId: Long, channelId: Long, title: String, at: Long): Long = createSession(botId, title, at)
    fun recentMessagesForChannel(botId: Long, channelId: Long, limit: Int): List<ChatMessage> = recentMessagesFor(botId, limit)

    // Piece 74: named chat sessions and bot sidebar organisation. Defaults keep older fakes working.
    fun sessions(includeHidden: Boolean = false): List<ChatSession> = emptyList()
    fun session(id: Long): ChatSession? = null
    fun ensureSession(botId: Long, at: Long): Long = 0L
    fun createSession(botId: Long, title: String, at: Long): Long = 0L
    fun renameSession(id: Long, title: String, at: Long) {}
    fun pinSession(id: Long, pinned: Boolean, at: Long) {}
    fun hideSession(id: Long, hidden: Boolean, at: Long) {}
    fun markSessionRead(id: Long) {}
    fun deleteSession(id: Long) {}
    fun markSessionUnread(id: Long, unread: Int, at: Long) {}

    // Per-bot permissions (piece 46). Null keeps everything allowed for in-memory tests.
    fun permissionBot(id: Long): Bot? = null

    // Piece 68: My details, bookings and payments. Defaults keep older fakes working.
    fun myDetailsJson(): String = ""
    fun saveMyDetailsJson(json: String) {}
    fun bookings(): List<BookingRow> = emptyList()
    fun addBooking(entry: BookingRow): BookingRow = entry
    fun updateBookingStatus(id: Long, status: String, at: Long): BookingRow? = null
    fun payments(): List<PaymentRow> = emptyList()
    fun addPayment(entry: PaymentRow): PaymentRow = entry

    // Piece 87: taught routines. Defaults keep older fakes working.
    fun taughtRoutines(botId: Long, channelId: Long): List<TaughtRoutine> = emptyList()
    fun allTaughtRoutines(): List<TaughtRoutine> = emptyList()
    fun taughtRoutine(id: Long): TaughtRoutine? = null
    fun addTaughtRoutine(routine: TaughtRoutine): Long = 0L
    fun updateTaughtRoutine(routine: TaughtRoutine): Boolean = false
    fun deleteTaughtRoutine(id: Long) {}
}

class InMemoryBackend : MemoryBackend {
    private data class StoredFact(val id: Long, val text: String, val source: String, val at: Long, val channelId: Long = ChannelRules.DEFAULT_ID)
    private data class StoredTask(val id: Long, var text: String, var status: String, var done: String, var at: Long, val channelId: Long = ChannelRules.DEFAULT_ID)
    private data class StoredMessage(val role: String, val content: String, val sessionId: Long = 0L)
    private data class StoredSession(val id: Long, val botId: Long, var title: String, var pinned: Boolean = false, var hidden: Boolean = false, var unread: Int = 0, val createdAt: Long, var updatedAt: Long, var lastLine: String = "", val channelId: Long = ChannelRules.DEFAULT_ID)
    private data class StoredNote(val id: Long, val text: String, val at: Long)

    private val factList = mutableListOf<StoredFact>()
    private val taskList = mutableListOf<StoredTask>()
    private val messageList = mutableListOf<StoredMessage>()
    private val sessionList = mutableListOf<StoredSession>()
    private var sessionSeq = 0L
    private val noteList = mutableListOf<StoredNote>()
    private var factSeq = 0L
    private var taskSeq = 0L
    private var noteSeq = 0L
    private val channelList = mutableListOf(Channel(ChannelRules.DEFAULT_ID, ChannelRules.DEFAULT_NAME))
    private var channelSeq = 1L

    override fun channels(): List<Channel> = ChannelRules.recentFirst(channelList.map { it.copy() })
    override fun channel(id: Long): Channel? = channelList.firstOrNull { it.id == id }?.copy()
    override fun ensureDefaultChannel(at: Long): Long { if (channelList.none { it.id == ChannelRules.DEFAULT_ID }) channelList.add(Channel(ChannelRules.DEFAULT_ID, ChannelRules.DEFAULT_NAME, createdAt = at, updatedAt = at)); return ChannelRules.DEFAULT_ID }
    override fun createChannel(name: String, instructions: String, at: Long): Long {
        val clean = ChannelRules.cleanName(name).ifBlank { ChannelRules.DEFAULT_NAME }
        if (channelList.any { it.name.equals(clean, true) }) return ChannelRules.DEFAULT_ID
        val id = ++channelSeq
        channelList.add(Channel(id, clean, ChannelRules.cleanAbout(instructions), at, at, 0L))
        return id
    }
    override fun updateChannel(id: Long, name: String, instructions: String, at: Long): Boolean {
        val i = channelList.indexOfFirst { it.id == id }
        if (i < 0) return false
        val cur = channelList[i]
        val clean = ChannelRules.cleanName(name).ifBlank { cur.name }
        channelList[i] = cur.copy(name = clean, instructions = ChannelRules.cleanAbout(instructions), updatedAt = at)
        return true
    }
    override fun touchChannel(id: Long, at: Long) {
        val i = channelList.indexOfFirst { it.id == id }
        if (i >= 0) channelList[i] = channelList[i].copy(lastUsedAt = at, updatedAt = maxOf(channelList[i].updatedAt, at))
    }

    override fun addFact(text: String, source: String, at: Long): Long = addFactForChannel(BotRules.ROOK_ID, ChannelRules.DEFAULT_ID, text, source, at)
    override fun addFactFor(botId: Long, text: String, source: String, at: Long): Long = addFactForChannel(botId, ChannelRules.DEFAULT_ID, text, source, at)
    override fun addFactForChannel(botId: Long, channelId: Long, text: String, source: String, at: Long): Long {
        val id = ++factSeq
        factList.add(StoredFact(id, text, source, at, channelId))
        return id
    }

    override fun facts(): List<Fact> = factsForChannel(BotRules.ROOK_ID, ChannelRules.DEFAULT_ID)
    override fun factsFor(botId: Long): List<Fact> = factsForChannel(botId, ChannelRules.DEFAULT_ID)
    override fun factsForChannel(botId: Long, channelId: Long): List<Fact> =
        factList.filter { it.channelId == channelId && (botId <= 0L || true) }
            .filter { it.text.isNotBlank() }
            .sortedWith(compareByDescending<StoredFact> { it.at }.thenByDescending { it.id })
            .map { Fact(it.id, it.text, it.at, it.source, it.channelId) }

    override fun deleteFact(id: Long) {
        factList.removeAll { it.id == id }
    }

    override fun addTask(text: String, at: Long): Long = addTaskForChannel(BotRules.ROOK_ID, ChannelRules.DEFAULT_ID, text, at)
    override fun addTaskFor(botId: Long, text: String, at: Long): Long = addTaskForChannel(botId, ChannelRules.DEFAULT_ID, text, at)
    override fun addTaskForChannel(botId: Long, channelId: Long, text: String, at: Long): Long {
        val id = ++taskSeq
        taskList.add(StoredTask(id, text, TaskStatus.OPEN, "", at, channelId))
        return id
    }

    override fun openTasks(): List<TaskItem> = openTasksForChannel(BotRules.ROOK_ID, ChannelRules.DEFAULT_ID)
    override fun openTasksFor(botId: Long): List<TaskItem> = openTasksForChannel(botId, ChannelRules.DEFAULT_ID)
    override fun openTasksForChannel(botId: Long, channelId: Long): List<TaskItem> =
        taskList.filter { TaskStatus.isOpen(it.status) && it.channelId == channelId }
            .sortedWith(compareByDescending<StoredTask> { it.at }.thenByDescending { it.id })
            .map { TaskItem(it.id, it.text, it.status, it.done, it.at, it.channelId) }

    override fun updateTask(id: Long, status: String, done: String, at: Long) {
        val t = taskList.firstOrNull { it.id == id } ?: return
        t.status = status
        t.done = done
        t.at = at
    }

    override fun addMessage(role: String, content: String, at: Long) {
        messageList.add(StoredMessage(role, content))
    }

    override fun recentMessages(limit: Int): List<ChatMessage> =
        messageList.takeLast(limit).map { ChatMessage(it.role, it.content) }

    override fun addMessageForSession(botId: Long, sessionId: Long, role: String, content: String, at: Long) {
        messageList.add(StoredMessage(role, content, sessionId))
        val s = sessionList.firstOrNull { it.id == sessionId } ?: return
        s.updatedAt = at
        s.lastLine = content
        if (s.title == "New chat" && role == "user") s.title = ChatOrgRules.suggestTitle(content)
        if (role == "assistant") s.unread += 1
    }

    override fun recentMessagesInSession(sessionId: Long, limit: Int): List<ChatMessage> =
        messageList.filter { it.sessionId == sessionId }.takeLast(limit).map { ChatMessage(it.role, it.content) }

    override fun sessions(includeHidden: Boolean): List<ChatSession> = sessionList
        .filter { includeHidden || !it.hidden }
        .sortedWith(compareByDescending<StoredSession> { it.pinned }.thenByDescending { it.updatedAt }.thenByDescending { it.id })
        .map { ChatSession(it.id, it.botId, it.title, it.pinned, it.hidden, it.unread, it.createdAt, it.updatedAt, it.lastLine, it.channelId) }

    override fun session(id: Long): ChatSession? = sessionList.firstOrNull { it.id == id }?.let { ChatSession(it.id, it.botId, it.title, it.pinned, it.hidden, it.unread, it.createdAt, it.updatedAt, it.lastLine, it.channelId) }

    override fun ensureSession(botId: Long, at: Long): Long = ensureSessionInChannel(botId, ChannelRules.DEFAULT_ID, at)
    override fun ensureSessionInChannel(botId: Long, channelId: Long, at: Long): Long {
        val existing = sessionList.filter { it.botId == botId && it.channelId == channelId && !it.hidden }.maxByOrNull { it.updatedAt }
        if (existing != null) return existing.id
        return createSessionInChannel(botId, channelId, "New chat", at)
    }

    override fun createSession(botId: Long, title: String, at: Long): Long = createSessionInChannel(botId, ChannelRules.DEFAULT_ID, title, at)
    override fun createSessionInChannel(botId: Long, channelId: Long, title: String, at: Long): Long {
        val id = ++sessionSeq
        sessionList.add(StoredSession(id, botId, title.ifBlank { "New chat" }, false, false, 0, at, at, "", channelId))
        return id
    }
    override fun sessionsInChannel(channelId: Long, includeHidden: Boolean): List<ChatSession> = sessionList
        .filter { it.channelId == channelId && (includeHidden || !it.hidden) }
        .sortedWith(compareByDescending<StoredSession> { it.pinned }.thenByDescending { it.updatedAt }.thenByDescending { it.id })
        .map { ChatSession(it.id, it.botId, it.title, it.pinned, it.hidden, it.unread, it.createdAt, it.updatedAt, it.lastLine, it.channelId) }
    override fun recentMessagesForChannel(botId: Long, channelId: Long, limit: Int): List<ChatMessage> {
        val ids = sessionList.filter { it.botId == botId && it.channelId == channelId }.map { it.id }.toSet()
        return messageList.filter { it.sessionId in ids }.takeLast(limit).map { ChatMessage(it.role, it.content) }
    }

    override fun renameSession(id: Long, title: String, at: Long) { sessionList.firstOrNull { it.id == id }?.let { it.title = title.trim().take(ChatOrgRules.MAX_TITLE).ifBlank { "New chat" }; it.updatedAt = at } }
    override fun pinSession(id: Long, pinned: Boolean, at: Long) { sessionList.firstOrNull { it.id == id }?.let { it.pinned = pinned; it.updatedAt = at } }
    override fun hideSession(id: Long, hidden: Boolean, at: Long) { sessionList.firstOrNull { it.id == id }?.let { it.hidden = hidden; it.updatedAt = at } }
    override fun markSessionRead(id: Long) { sessionList.firstOrNull { it.id == id }?.let { it.unread = 0 } }
    override fun deleteSession(id: Long) { sessionList.removeAll { it.id == id }; messageList.removeAll { it.sessionId == id } }
    override fun markSessionUnread(id: Long, unread: Int, at: Long) { sessionList.firstOrNull { it.id == id }?.let { it.unread = unread.coerceAtLeast(0); it.updatedAt = at } }

    override fun addNote(text: String, at: Long) {
        noteList.add(StoredNote(++noteSeq, text, at))
    }

    override fun notes(): List<Note> =
        noteList.sortedWith(compareByDescending<StoredNote> { it.at }.thenByDescending { it.id })
            .map { Note(it.id, it.text, it.at) }

    private var myDetailsRaw = ""
    private val bookingList = mutableListOf<BookingRow>()
    private val paymentList = mutableListOf<PaymentRow>()
    private var bookingSeq = 0L
    private var paymentSeq = 0L
    private val taughtList = mutableListOf<TaughtRoutine>()
    private var taughtSeq = 0L

    override fun taughtRoutines(botId: Long, channelId: Long): List<TaughtRoutine> =
        TaughtRoutineRules.channelRoutines(taughtList, botId, channelId)
    override fun allTaughtRoutines(): List<TaughtRoutine> = taughtList.toList()
    override fun taughtRoutine(id: Long): TaughtRoutine? = taughtList.firstOrNull { it.id == id }
    override fun addTaughtRoutine(routine: TaughtRoutine): Long {
        val clean = TaughtRoutineRules.normalize(routine)
        val id = ++taughtSeq
        taughtList.add(clean.copy(id = id))
        return id
    }
    override fun updateTaughtRoutine(routine: TaughtRoutine): Boolean {
        val i = taughtList.indexOfFirst { it.id == routine.id }
        if (i < 0) return false
        taughtList[i] = TaughtRoutineRules.normalize(routine)
        return true
    }
    override fun deleteTaughtRoutine(id: Long) { taughtList.removeAll { it.id == id } }

    override fun myDetailsJson(): String = myDetailsRaw
    override fun saveMyDetailsJson(json: String) { myDetailsRaw = json }
    override fun bookings(): List<BookingRow> = bookingList.sortedWith(compareByDescending<BookingRow> { it.createdAt }.thenByDescending { it.id })
    override fun addBooking(entry: BookingRow): BookingRow {
        val saved = entry.copy(id = ++bookingSeq)
        bookingList.add(saved)
        return saved
    }
    override fun updateBookingStatus(id: Long, status: String, at: Long): BookingRow? {
        val i = bookingList.indexOfFirst { it.id == id }
        if (i < 0) return null
        bookingList[i] = bookingList[i].copy(status = status, updatedAt = at)
        return bookingList[i]
    }
    override fun payments(): List<PaymentRow> = paymentList.sortedWith(compareByDescending<PaymentRow> { it.createdAt }.thenByDescending { it.id })
    override fun addPayment(entry: PaymentRow): PaymentRow {
        val saved = entry.copy(id = ++paymentSeq)
        paymentList.add(saved)
        return saved
    }
}

/**
 * Durable memory rules. Every write is skipped in Abliterated (incognito) mode.
 * The prompt block is small: at most 15 facts and the open tasks, under ~600 tokens.
 */
class MemoryService(
    private val backend: MemoryBackend,
    private val incognito: () -> Boolean = { false },
    val botId: Long = BotRules.ROOK_ID,
    channelId: Long = ChannelRules.DEFAULT_ID,
    private val clock: () -> Long = { System.currentTimeMillis() }
) {
    /** Piece 74: the session that new messages go into. 0 means the active chat is not session-scoped yet. */
    var activeSessionId: Long = 0L
    /** Piece 85: the channel this service reads and writes. Always Main unless the UI switches. */
    var activeChannelId: Long = channelId.takeIf { it > 0L } ?: ChannelRules.DEFAULT_ID

    fun isIncognito(): Boolean = incognito()

    // ---- Piece 87: taught routines stay inside their bot and channel. Abliterated reads and writes nothing. ----
    fun taughtRoutines(botId: Long = this.botId, channelId: Long = activeChannelId): List<TaughtRoutine> =
        if (incognito()) emptyList() else backend.taughtRoutines(botId, channelId)
    fun saveTaughtRoutine(name: String, description: String, steps: List<RoutineStep>, botId: Long = this.botId, channelId: Long = activeChannelId): Pair<Long, String?> {
        if (incognito()) return Pair(0L, TaughtRoutineRules.ABL_OFF)
        val cleanSteps = steps.mapIndexed { i, s -> s.copy(id = s.id.ifBlank { "s${i + 1}" }) }
        val err = TaughtRoutineRules.validate(name, description, cleanSteps)
        if (err != null) return Pair(0L, err)
        val now = clock()
        val routine = TaughtRoutineRules.normalize(TaughtRoutine(0L, name, description, botId, channelId, cleanSteps, now, now))
        val id = backend.addTaughtRoutine(routine)
        return Pair(id, if (id > 0L) null else "Could not save the routine.")
    }
    fun updateTaughtRoutine(routine: TaughtRoutine): String? {
        if (incognito()) return TaughtRoutineRules.ABL_OFF
        val err = TaughtRoutineRules.validate(routine.name, routine.description, routine.steps)
        if (err != null) return err
        val clean = TaughtRoutineRules.normalize(routine.copy(updatedAt = clock()))
        return if (backend.updateTaughtRoutine(clean)) null else "That routine was not found."
    }
    fun deleteTaughtRoutine(id: Long) { if (!incognito()) backend.deleteTaughtRoutine(id) }

    /** This bot's saved row for permission checks; null means all allowed (older tests). */
    fun permissionBot(): Bot? = backend.permissionBot(botId)

    // ---- Piece 68: My details, bookings and payments. Abliterated reads and writes nothing. ----
    fun myDetails(): BookingDetails {
        if (incognito()) return BookingDetails()
        val raw = backend.myDetailsJson()
        if (raw.isBlank()) return BookingDetails()
        return try {
            val o = JSONObject(raw)
            BookingRules.normalizeDetails(BookingDetails(o.optString("name"), o.optString("email"), o.optString("phone"), o.optString("date"), o.optString("time"), o.optString("partySize")))
        } catch (e: Exception) { BookingDetails() }
    }

    fun saveMyDetails(raw: BookingDetails): Pair<Boolean, String> {
        if (incognito()) return Pair(false, BookingRules.ABL_OFF_BODY)
        val (ok, d) = BookingRules.validDetails(raw)
        if (!ok) return Pair(false, BookingRules.MY_DETAILS_REQUIRED)
        val json = JSONObject().apply {
            put("name", d.name); put("email", d.email); put("phone", d.phone)
            put("date", d.date); put("time", d.time); put("partySize", d.partySize)
        }.toString()
        backend.saveMyDetailsJson(json)
        SyncHooks.saved()
        return Pair(true, BookingRules.MY_DETAILS_SAVED)
    }

    fun bookings(): List<BookingRow> = if (incognito()) emptyList() else backend.bookings()

    fun addBooking(entry: BookingRow): BookingRow? {
        if (incognito()) return null
        val now = clock()
        val saved = backend.addBooking(entry.copy(id = 0L, status = BookingRules.STATUS_BOOKED, createdAt = now, updatedAt = now, botId = botId))
        SyncHooks.saved()
        return saved
    }

    fun updateBookingStatus(id: Long, status: String): BookingRow? {
        if (incognito()) return null
        val saved = backend.updateBookingStatus(id, if (status == BookingRules.STATUS_CANCELLED) BookingRules.STATUS_CANCELLED else BookingRules.STATUS_BOOKED, clock())
        SyncHooks.saved()
        return saved
    }

    fun payments(): List<PaymentRow> = if (incognito()) emptyList() else backend.payments()

    fun addPayment(entry: PaymentRow): PaymentRow? {
        if (incognito()) return null
        val saved = backend.addPayment(entry.copy(id = 0L, status = BookingRules.PAYMENT_STATUS_APPROVED, createdAt = clock(), botId = botId, last4 = entry.last4.filter { it.isDigit() }.takeLast(4)))
        SyncHooks.saved()
        return saved
    }

    private fun channelKey(): Long = activeChannelId.takeIf { it > 0L } ?: ChannelRules.DEFAULT_ID

    fun remember(text: String, source: String = "chat"): String {
        if (incognito()) return "Not saved: incognito mode writes nothing to memory."
        val clean = text.trim().replace(Regex("\\s+"), " ").take(MAX_FACT_CHARS)
        if (clean.isEmpty()) return "Nothing to remember: the text was empty."
        val existing = backend.factsForChannel(botId, channelKey()).firstOrNull { it.text.equals(clean, ignoreCase = true) }
        if (existing != null) return "Already remembered: $clean"
        backend.addFactForChannel(botId, channelKey(), clean, source, clock())
        SyncHooks.saved()
        return "Remembered: $clean"
    }

    fun recall(query: String): List<String> {
        if (incognito()) return emptyList()
        val q = tokens(query).distinct()
        val ranked = rankFacts(backend.factsForChannel(botId, channelKey()), query)
        val hits = if (q.isEmpty()) ranked else ranked.filter { f -> tokens(f.text).any { it in q } }
        return hits.take(RECALL_LIMIT).map { it.text }
    }

    fun recallText(query: String): String {
        if (incognito()) return "Memory is off in incognito mode. Nothing is read or written."
        val hits = recall(query)
        if (hits.isEmpty()) return "No matching facts in memory."
        return hits.joinToString("\n") { "- $it" }
    }

    fun facts(): List<Fact> = if (incognito()) emptyList() else backend.factsForChannel(botId, channelKey())

    fun deleteFact(id: Long): Boolean {
        if (incognito()) return false
        if (backend.factsForChannel(botId, channelKey()).none { it.id == id }) return false
        backend.deleteFact(id)
        SyncHooks.saved()
        return true
    }

    /** Writes a new task as open before any model call. Null in incognito mode. */
    fun startTask(text: String): Long? {
        if (incognito()) return null
        val clean = text.trim()
        if (clean.isEmpty()) return null
        return backend.addTaskForChannel(botId, channelKey(), clean.take(MAX_TASK_CHARS), clock())
    }

    fun touchTask(id: Long?, status: String, step: String) {
        if (id == null || incognito()) return
        backend.updateTask(id, status, step.take(300), clock())
    }

    fun finishTask(id: Long?, status: String, summary: String) {
        if (id == null || incognito()) return
        backend.updateTask(id, status, summary.take(300), clock())
    }

    fun openTasks(): List<TaskItem> = if (incognito()) emptyList() else backend.openTasksForChannel(botId, channelKey())

    fun saveMessage(role: String, content: String) {
        if (incognito()) return
        var sid = activeSessionId
        if (sid <= 0L) { sid = backend.ensureSessionInChannel(botId, channelKey(), clock()); activeSessionId = sid }
        backend.addMessageForSession(botId, sid, role, content.take(MAX_MESSAGE_CHARS), clock())
    }

    fun recentMessages(limit: Int = 40): List<ChatMessage> =
        if (incognito()) emptyList()
        else if (activeSessionId > 0L) backend.recentMessagesInSession(activeSessionId, limit)
        else backend.recentMessagesForChannel(botId, channelKey(), limit)

    fun sessions(includeHidden: Boolean = false): List<ChatSession> = if (incognito()) emptyList() else backend.sessionsInChannel(channelKey(), includeHidden)
    fun currentSession(): ChatSession? = if (incognito() || activeSessionId <= 0L) null else backend.session(activeSessionId)
    fun newSession(): Long {
        if (incognito()) return 0L
        val id = backend.createSessionInChannel(botId, channelKey(), "New chat", clock())
        activeSessionId = id
        return id
    }
    fun openSession(id: Long) { activeSessionId = id; if (!incognito()) backend.markSessionRead(id) }
    fun renameSession(id: Long, title: String) { if (!incognito()) backend.renameSession(id, title, clock()) }
    fun pinSession(id: Long, pinned: Boolean) { if (!incognito()) backend.pinSession(id, pinned, clock()) }
    fun hideSession(id: Long, hidden: Boolean) { if (!incognito()) backend.hideSession(id, hidden, clock()) }
    fun deleteSession(id: Long) {
        if (incognito()) return
        backend.deleteSession(id)
        if (activeSessionId == id) activeSessionId = 0L
    }

    /** One short line per session so a new session can catch up fast. */
    fun logSession() {
        if (incognito()) return
        val msgs = backend.recentMessagesForChannel(botId, channelKey(), 1000)
        if (msgs.isEmpty()) return
        val lastUser = msgs.lastOrNull { it.role == "user" }?.content?.replace(Regex("\\s+"), " ")?.take(80) ?: ""
        val open = backend.openTasksForChannel(botId, channelKey()).size
        val line = "Session: ${msgs.size} messages, $open open task(s), last ask: $lastUser"
        backend.addNote(line, clock())
    }

    /** System prompt addition for the start of every turn. Empty in incognito mode. */
    fun promptBlock(query: String): String {
        if (incognito()) return ""
        val facts = rankFacts(backend.factsForChannel(botId, channelKey()), query).take(PROMPT_FACTS)
        val tasks = backend.openTasksForChannel(botId, channelKey()).take(PROMPT_TASKS)
        val channel = backend.channel(channelKey()) ?: Channel(ChannelRules.DEFAULT_ID, ChannelRules.DEFAULT_NAME)
        val sb = StringBuilder()
        val hasChannelBlock = channel.id != ChannelRules.DEFAULT_ID || channel.instructions.isNotBlank()
        if (hasChannelBlock) sb.append(ChannelRules.promptBlock(channel)).append('\n')
        if (facts.isNotEmpty()) {
            sb.append(if (hasChannelBlock) "What you remember in this channel (most relevant first):\n" else "What you remember about Corbin (most relevant first):\n")
            for (f in facts) {
                sb.append("- ").append(f.text)
                sb.append(" (learned ").append(day(f.learnedAt)).append(", from ").append(f.source).append(")\n")
            }
        }
        if (tasks.isNotEmpty()) {
            sb.append(if (hasChannelBlock) "Open tasks from this channel (not finished yet):\n" else "Open tasks from earlier (not finished yet):\n")
            for (t in tasks) {
                sb.append("- [").append(t.status).append("] ").append(t.text)
                if (t.done.isNotBlank()) sb.append(" (last step: ").append(t.done).append(")")
                sb.append("\n")
            }
        }
        var out = sb.toString().trim()
        if (out.length > MAX_PROMPT_CHARS) {
            out = out.take(MAX_PROMPT_CHARS).substringBeforeLast('\n', out.take(MAX_PROMPT_CHARS)).trim()
        }
        return out
    }

    companion object {
        const val PROMPT_FACTS = 15
        const val PROMPT_TASKS = 10
        const val RECALL_LIMIT = 5
        const val MAX_FACT_CHARS = 200
        const val MAX_TASK_CHARS = 300
        const val MAX_MESSAGE_CHARS = 4000
        const val MAX_PROMPT_CHARS = 2200 // about 550 tokens

        private val STOP = setOf(
            "the", "and", "for", "that", "this", "with", "what", "when", "where", "who", "why", "how",
            "are", "was", "were", "you", "your", "his", "her", "have", "has", "had", "did", "does",
            "can", "could", "would", "should", "about", "from", "they", "them", "then", "than", "into",
            "please", "tell", "give", "make", "just", "like", "want", "need", "know", "remember"
        )

        fun tokens(text: String): List<String> =
            text.lowercase(Locale.US).split(Regex("[^a-z0-9]+")).filter { it.length > 1 && it !in STOP }

        /** Keyword overlap ranking. Ties go to the newest fact (backend order). */
        fun rankFacts(facts: List<Fact>, query: String): List<Fact> {
            val q = tokens(query).distinct()
            if (q.isEmpty()) return facts
            return facts.sortedByDescending { f ->
                val ft = tokens(f.text).toSet()
                q.count { it in ft }
            }
        }

        private fun day(at: Long): String =
            SimpleDateFormat("yyyy-MM-dd", Locale.US).format(Date(at))
    }
}
