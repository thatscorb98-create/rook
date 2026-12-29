package com.corbin.pocketagent

import android.os.Handler
import android.os.Looper
import kotlinx.coroutines.CancellationException
import kotlinx.coroutines.CompletableDeferred
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.sync.Mutex
import kotlinx.coroutines.sync.withLock
import kotlinx.coroutines.withContext
import kotlinx.coroutines.withTimeoutOrNull
import java.io.File
import java.util.Locale
import org.json.JSONObject
import org.json.JSONArray

/** What the browser reports back to the agent after a page loads. */
data class PageInfo(
    val url: String,
    val title: String,
    val text: String,
    val error: String?
)

/** The web page a BrowserActivity is showing, as the agent can use it. Implemented by BrowserActivity. */
interface WebHost {
    suspend fun load(url: String): PageInfo
    suspend fun readPage(): String
    suspend fun click(target: String): String
    suspend fun typeInto(field: String, text: String): String
    suspend fun scroll(direction: String): String
    suspend fun waitFor(ms: Long?, text: String?): String
    suspend fun goBack(): String
    suspend fun describe(): String
    suspend fun uploadFile(field: String, file: File): String
    fun closeBrowser()
    suspend fun snapshot(): WebPageInfo? = null
    suspend fun inspect(action: String, target: String): WebActions.LocatorResult? = null
    suspend fun exactClick(target: String): String = click(target)
    suspend fun exactTypeInto(field: String, text: String): String = typeInto(field, text)
    suspend fun selectOption(field: String, option: String): String = "Error: choosing a select option is not available in this browser."
    suspend fun toggleCheckbox(field: String, checked: Boolean): String = "Error: ticking a checkbox is not available in this browser."
    suspend fun screenshotPng(): String? = null
    suspend fun askUserSignIn(): Boolean = false
    suspend fun vaultFillAndSignIn(username: String, secret: String): Boolean = false
    suspend fun fillBookingDetails(details: BookingDetails): FillResult = FillResult(false, error = "booking fill is not available in this browser")
    suspend fun fillPaymentDetails(card: PaymentCard): FillResult = FillResult(false, error = "payment fill is not available in this browser")
}

/** Tool-facing web operations, so the tool runner can be tested with a fake browser. */
interface WebOps {
    suspend fun open(url: String): PageInfo
    suspend fun readPage(): String
    suspend fun click(target: String): String
    suspend fun typeInto(field: String, text: String): String
    suspend fun scroll(direction: String): String
    suspend fun waitFor(ms: Long?, text: String?): String
    suspend fun goBack(): String
    suspend fun describe(): String
    suspend fun uploadFile(field: String, file: File): String
    suspend fun snapshot(): WebPageInfo? = null
    suspend fun inspect(action: String, target: String): WebActions.LocatorResult? = null
    suspend fun exactClick(target: String): String = click(target)
    suspend fun exactTypeInto(field: String, text: String): String = typeInto(field, text)
    suspend fun selectOption(field: String, option: String): String = "Error: choosing a select option is not available in this browser."
    suspend fun toggleCheckbox(field: String, checked: Boolean): String = "Error: ticking a checkbox is not available in this browser."
    suspend fun screenshotPng(): String? = null
    suspend fun askUserSignIn(): Boolean = false
    suspend fun vaultFillAndSignIn(username: String, secret: String): Boolean = false
    suspend fun fillBookingDetails(details: BookingDetails): FillResult = FillResult(false, error = "booking fill is not available in this browser")
    suspend fun fillPaymentDetails(card: PaymentCard): FillResult = FillResult(false, error = "payment fill is not available in this browser")
}

/**
 * Connects the agent loop (in MainActivity) to BrowserActivity.
 * The first open() launches the browser; after that, BrowserActivity registers itself as [host]
 * and every web tool talks to that same WebView (cookies stay in the app's own store).
 */
object BrowserBridge {
    @Volatile
    var launch: ((String) -> Unit)? = null

    @Volatile
    var host: WebHost? = null

    private var initialWaiter: CompletableDeferred<PageInfo>? = null
    private val main = Handler(Looper.getMainLooper())

    // One WebView, many helpers: run browser commands one at a time so two helpers cannot trip over each other.
    private val lock = Mutex()

    suspend fun open(url: String): PageInfo = lock.withLock {
        val h = host
        if (h != null) {
            if (h is TakeoverHost) h.awaitTurn()
            return@withLock try {
                withContext(Dispatchers.Main) {
                    withTimeoutOrNull(60_000) { h.load(url) }
                } ?: PageInfo(url, "", "", "Timed out after 60 seconds waiting for the page to load.")
            } catch (e: CancellationException) {
                throw e
            } catch (e: Exception) {
                PageInfo(url, "", "", "Could not open the page: ${e.message ?: "unknown error"}")
            }
        }
        val launcher = launch
            ?: return@withLock PageInfo(url, "", "", "The in-app browser is not ready. Go back to the chat and try again.")
        val deferred = CompletableDeferred<PageInfo>()
        synchronized(this) { initialWaiter = deferred }
        main.post { launcher(url) }
        val result = withTimeoutOrNull(60_000) { deferred.await() }
        synchronized(this) { if (initialWaiter === deferred) initialWaiter = null }
        result ?: PageInfo(url, "", "", "Timed out after 60 seconds waiting for the browser to open.")
    }

    /** Opens saved local HTML in the browser card. Never requires an internet request. */
    suspend fun openHtml(displayUrl: String, html: String): PageInfo = lock.withLock {
        val h = host
        if (h != null) {
            if (h is TakeoverHost) h.awaitTurn()
            if (h is HtmlPreviewHost) {
                return@withLock try {
                    withContext(Dispatchers.Main) {
                        withTimeoutOrNull(30_000) { h.loadHtml(displayUrl, html) }
                    } ?: PageInfo(displayUrl, "", "", "Timed out waiting for the demo page to open.")
                } catch (e: CancellationException) {
                    throw e
                } catch (e: Exception) {
                    PageInfo(displayUrl, "", "", "Could not open the demo page: ${e.message ?: "unknown error"}")
                }
            }
        }
        val launcher = previewLauncher
            ?: return@withLock PageInfo(displayUrl, "", "", "The in-chat browser is not ready. Go back to the chat and try again.")
        val deferred = CompletableDeferred<PageInfo>()
        synchronized(this) { initialWaiter = deferred }
        main.post { launcher(displayUrl, html) }
        val result = withTimeoutOrNull(30_000) { deferred.await() }
        synchronized(this) { if (initialWaiter === deferred) initialWaiter = null }
        result ?: PageInfo(displayUrl, "", "", "Timed out waiting for the demo page to open.")
    }

    /** MainActivity sets this to open the chat browser card with local HTML. */
    @Volatile
    var previewLauncher: ((String, String) -> Unit)? = null

    /** BrowserActivity calls this when its WebView has loaded the first page. */
    fun deliverInitial(info: PageInfo) {
        val d = synchronized(this) { val x = initialWaiter; initialWaiter = null; x }
        if (d != null && !d.isCompleted) d.complete(info)
    }

    /** BrowserActivity calls this when it goes away. */
    fun hostGone(h: WebHost) {
        if (host === h) host = null
    }

    fun closeBrowser() {
        val h = host ?: return
        main.post { h.closeBrowser() }
    }

    private suspend fun command(timeoutMs: Long, block: suspend (WebHost) -> String): String = lock.withLock {
        val h = host ?: return@withLock "Error: the browser is not open. Call open_url first."
        if (h is TakeoverHost) h.awaitTurn()
        try {
            withContext(Dispatchers.Main) {
                withTimeoutOrNull(timeoutMs) { block(h) }
            } ?: "Error: the browser did not answer in time."
        } catch (e: CancellationException) {
            throw e
        } catch (e: Exception) {
            "Error: ${e.message ?: "browser command failed"}"
        }
    }

    suspend fun readPage(): String = command(25_000) { it.readPage() }
    suspend fun click(target: String): String = command(55_000) { it.click(target) }
    suspend fun typeInto(field: String, text: String): String = command(30_000) { it.typeInto(field, text) }
    suspend fun scroll(direction: String): String = command(15_000) { it.scroll(direction) }
    suspend fun waitFor(ms: Long?, text: String?): String = command(25_000) { it.waitFor(ms, text) }
    suspend fun goBack(): String = command(50_000) { it.goBack() }
    suspend fun describe(): String = command(25_000) { it.describe() }
    suspend fun uploadFile(field: String, file: File): String = command(35_000) { it.uploadFile(field, file) }
    suspend fun snapshot(): WebPageInfo? = lock.withLock {
        val h = host ?: return@withLock null
        if (h is TakeoverHost) h.awaitTurn()
        try {
            withContext(Dispatchers.Main) { withTimeoutOrNull(20_000) { h.snapshot() } }
        } catch (e: CancellationException) { throw e } catch (e: Exception) { null }
    }
    suspend fun inspect(action: String, target: String): WebActions.LocatorResult? = lock.withLock {
        val h = host ?: return@withLock null
        if (h is TakeoverHost) h.awaitTurn()
        try {
            withContext(Dispatchers.Main) { withTimeoutOrNull(20_000) { h.inspect(action, target) } }
        } catch (e: CancellationException) { throw e } catch (e: Exception) { null }
    }
    suspend fun exactClick(target: String): String = command(55_000) { it.exactClick(target) }
    suspend fun exactTypeInto(field: String, text: String): String = command(30_000) { it.exactTypeInto(field, text) }
    suspend fun selectOption(field: String, option: String): String = command(30_000) { it.selectOption(field, option) }
    suspend fun toggleCheckbox(field: String, checked: Boolean): String = command(30_000) { it.toggleCheckbox(field, checked) }
    suspend fun screenshotPng(): String? = lock.withLock {
        val h = host ?: return@withLock null
        if (h is TakeoverHost) h.awaitTurn()
        try {
            withContext(Dispatchers.Main) { withTimeoutOrNull(25_000) { h.screenshotPng() } }
        } catch (e: CancellationException) { throw e } catch (e: Exception) { null }
    }
    suspend fun askUserSignIn(): Boolean = lock.withLock {
        val h = host ?: return@withLock false
        try {
            withContext(Dispatchers.Main) { withTimeoutOrNull(600_000) { h.askUserSignIn() } } ?: false
        } catch (e: CancellationException) { throw e } catch (e: Exception) { false }
    }
    /** Piece 67: approved fill and sign-in. The secret only goes to page JS. */
    suspend fun vaultFillAndSignIn(username: String, secret: String): Boolean = lock.withLock {
        val h = host ?: return@withLock false
        if (h is TakeoverHost) h.awaitTurn()
        try {
            withContext(Dispatchers.Main) { withTimeoutOrNull(45_000) { h.vaultFillAndSignIn(username, secret) } } ?: false
        } catch (e: CancellationException) { throw e } catch (e: Exception) { false }
    }

    /** Piece 68: approved booking form fill. Booking details only, never payment fields. */
    suspend fun fillBookingDetails(details: BookingDetails): FillResult = lock.withLock {
        val h = host ?: return@withLock FillResult(false, error = "the browser is not open")
        if (h is TakeoverHost) h.awaitTurn()
        try {
            withContext(Dispatchers.Main) { withTimeoutOrNull(30_000) { h.fillBookingDetails(details) } }
                ?: FillResult(false, error = "the page did not answer in time")
        } catch (e: CancellationException) { throw e } catch (e: Exception) { FillResult(false, error = "could not fill the booking form") }
    }

    /** Piece 68: approved payment form fill. Card values only go to page JS; labels come back. */
    suspend fun fillPaymentDetails(card: PaymentCard): FillResult = lock.withLock {
        val h = host ?: return@withLock FillResult(false, error = "the browser is not open")
        if (h is TakeoverHost) h.awaitTurn()
        try {
            withContext(Dispatchers.Main) { withTimeoutOrNull(30_000) { h.fillPaymentDetails(card) } }
                ?: FillResult(false, error = "the page did not answer in time")
        } catch (e: CancellationException) { throw e } catch (e: Exception) { FillResult(false, error = "could not fill the payment form") }
    }
}

/** The real browser behind the WebOps tools. */
object BrowserWeb : WebOps {
    override suspend fun open(url: String): PageInfo = BrowserBridge.open(url)
    override suspend fun readPage(): String = BrowserBridge.readPage()
    override suspend fun click(target: String): String = BrowserBridge.click(target)
    override suspend fun typeInto(field: String, text: String): String = BrowserBridge.typeInto(field, text)
    override suspend fun scroll(direction: String): String = BrowserBridge.scroll(direction)
    override suspend fun waitFor(ms: Long?, text: String?): String = BrowserBridge.waitFor(ms, text)
    override suspend fun goBack(): String = BrowserBridge.goBack()
    override suspend fun describe(): String = BrowserBridge.describe()
    override suspend fun uploadFile(field: String, file: File): String = BrowserBridge.uploadFile(field, file)
    override suspend fun snapshot(): WebPageInfo? = BrowserBridge.snapshot()
    override suspend fun inspect(action: String, target: String): WebActions.LocatorResult? = BrowserBridge.inspect(action, target)
    override suspend fun exactClick(target: String): String = BrowserBridge.exactClick(target)
    override suspend fun exactTypeInto(field: String, text: String): String = BrowserBridge.exactTypeInto(field, text)
    override suspend fun selectOption(field: String, option: String): String = BrowserBridge.selectOption(field, option)
    override suspend fun toggleCheckbox(field: String, checked: Boolean): String = BrowserBridge.toggleCheckbox(field, checked)
    override suspend fun screenshotPng(): String? = BrowserBridge.screenshotPng()
    override suspend fun askUserSignIn(): Boolean = BrowserBridge.askUserSignIn()
    override suspend fun vaultFillAndSignIn(username: String, secret: String): Boolean = BrowserBridge.vaultFillAndSignIn(username, secret)
    override suspend fun fillBookingDetails(details: BookingDetails): FillResult = BrowserBridge.fillBookingDetails(details)
    override suspend fun fillPaymentDetails(card: PaymentCard): FillResult = BrowserBridge.fillPaymentDetails(card)
}

/** Opens the Android share sheet with a file. Implemented in MainActivity. */
object ShareBridge {
    @Volatile
    var launch: ((File) -> String)? = null

    private val main = Handler(Looper.getMainLooper())

    suspend fun share(file: File): String {
        val l = launch ?: return "Sharing is not ready. Go back to the chat and try again."
        val deferred = CompletableDeferred<String>()
        main.post { deferred.complete(l(file)) }
        return withTimeoutOrNull(5_000) { deferred.await() } ?: "Sharing timed out."
    }
}

/** Posts an Android notification ("Rook" channel). Implemented in MainActivity (asks permission first). */
object NotifyBridge {
    @Volatile
    var post: (suspend (String, String) -> String)? = null

    suspend fun notify(title: String, text: String): String {
        val p = post ?: return "Notifications are not ready. Go back to the chat and try again."
        return p(title, text)
    }
}

/** One file Corbin picked and handed to the model. */
data class Attachment(
    val name: String,
    val mime: String,
    val text: String? = null,
    val base64: String? = null,
    val bytes: Long = 0L,
    val kind: AttachmentKind = AttachmentKind.OTHER,
    val savedName: String = "",
    val noModel: Boolean = false,
    val directLine: String = "",
    val hidden: Boolean = false,
    val pageCount: Int = 0,
    val readPages: Int = 0,
    val unreadablePages: List<Int> = emptyList(),
    val scanned: Boolean = false,
    val resizeNote: String = ""
)

/** A pending ask() question: the UI shows a card, Corbin answers, the tool gets the answer. */
class AskRegistry {
    private val pending = LinkedHashMap<Long, CompletableDeferred<String>>()
    private var nextId = 1L

    @Synchronized
    fun create(): Long {
        val id = nextId++
        pending[id] = CompletableDeferred()
        return id
    }

    suspend fun await(id: Long): String? {
        val d = synchronized(this) { pending[id] } ?: return null
        return try {
            d.await()
        } catch (e: CancellationException) {
            throw e
        } finally {
            synchronized(this) { pending.remove(id) }
        }
    }

    fun answer(id: Long, text: String): Boolean {
        val d = synchronized(this) { pending.remove(id) } ?: return false
        return d.complete(text)
    }

    fun cancelAll() {
        val all = synchronized(this) { pending.values.toList().also { pending.clear() } }
        for (d in all) {
            if (!d.isCompleted) d.completeExceptionally(CancellationException("ask cancelled"))
        }
    }
}

object AskBridge {
    @Volatile
    var show: ((Long, String) -> Unit)? = null
    val registry = AskRegistry()

    suspend fun ask(question: String): String? {
        val id = registry.create()
        val h = show
        if (h == null) {
            registry.answer(id, "")
            return null
        }
        h(id, question)
        return registry.await(id)
    }
}

/** Lets a tool open the same file picker that the Attach button uses. */
object AttachBridge {
    @Volatile
    var pick: (suspend () -> Attachment?)? = null

    suspend fun pickFile(): Attachment? = pick?.invoke()
}

data class ToolResult(val text: String, val ok: Boolean, val attachments: List<Attachment> = emptyList())

data class WebActionEntry(val at: Long, val action: String, val ok: Boolean, val line: String, val button: String = "", val page: String = "")

/** Per-turn web action journal so a finished run keeps the exact steps. */
object WebActionJournal {
    private val lock = Any()
    private val entries = mutableListOf<WebActionEntry>()
    fun add(e: WebActionEntry) { synchronized(lock) { entries.add(e); if (entries.size > 80) entries.removeAt(0) } }
    fun clear() { synchronized(lock) { entries.clear() } }
    fun snapshot(): List<WebActionEntry> = synchronized(lock) { entries.toList() }
    fun snapshotJson(): String {
        val arr = org.json.JSONArray()
        for (e in snapshot()) {
            arr.put(JSONObject().apply {
                put("at", e.at); put("action", e.action); put("ok", e.ok); put("line", e.line)
                put("button", e.button); put("page", e.page)
            })
        }
        return arr.toString()
    }
}

data class VaultToolEntry(val id: Long, val site: String, val url: String, val username: String, val note: String, val kind: String = "login", val name: String = "", val botId: Long = 1L)
data class VaultToolLookup(val entries: List<VaultToolEntry> = emptyList(), val message: String? = null, val ok: Boolean = true)
data class VaultToolUse(val ok: Boolean, val entry: VaultToolEntry? = null, val secret: String? = null, val message: String? = null)

/** Reads saved Vault metadata for a bot and resolves one entry for an approved page fill. Secrets never leave the Vault. */
interface VaultToolOps {
    suspend fun search(query: String): VaultToolLookup
    /** Finds metadata only; the secret is read only after permission and approval pass. */
    suspend fun find(query: String, pageUrl: String, botId: Long): VaultToolUse = VaultToolUse(false, message = "Vault use is not available here.")
    suspend fun secret(id: Long): String? = null
    suspend fun markUsed(id: Long, at: Long) {}
}

object RealVaultToolOps : VaultToolOps {
    override suspend fun search(query: String): VaultToolLookup {
        if (!VaultSession.isUnlocked()) return VaultToolLookup(message = "Vault is locked. Unlock it first.", ok = false)
        val ctx = JobApp.context ?: return VaultToolLookup(message = "Vault is not available here.", ok = false)
        val hits = VaultRules.search(VaultStore(MemoryDb(ctx)).logins(), query)
        return VaultToolLookup(hits.map { VaultToolEntry(it.id, it.site, it.url, it.username, it.note, it.kind, it.name, it.botId) })
    }
    override suspend fun find(query: String, pageUrl: String, botId: Long): VaultToolUse {
        if (!VaultSession.isUnlocked()) return VaultToolUse(false, message = "Vault is locked. Unlock it first.")
        val ctx = JobApp.context ?: return VaultToolUse(false, message = "Vault is not available here.")
        val store = VaultStore(MemoryDb(ctx))
        val hit = store.findForUse(botId, query, pageUrl) ?: return VaultToolUse(true)
        return VaultToolUse(true, VaultToolEntry(hit.id, hit.site, hit.url, hit.username, hit.note, hit.kind, hit.name, hit.botId))
    }
    override suspend fun secret(id: Long): String? {
        if (!VaultSession.isUnlocked()) return null
        val ctx = JobApp.context ?: return null
        return try { VaultStore(MemoryDb(ctx)).password(id) } catch (e: Exception) { null }
    }
    override suspend fun markUsed(id: Long, at: Long) {
        val ctx = JobApp.context ?: return
        try { VaultStore(MemoryDb(ctx)).touchLastUsed(id, at) } catch (e: Exception) { }
    }
}

data class PaymentUseResult(val ok: Boolean, val last4: String = "", val error: String = "")

/** Reads the saved card only inside the app after a fresh payment approval. Card values never go to chat or logs. */
interface PaymentToolOps {
    suspend fun publicCard(): PaymentCardPublic?
    suspend fun use(): PaymentUseResult = PaymentUseResult(false, error = BookingRules.PAYMENT_NO_CARD)
}

object RealPaymentToolOps : PaymentToolOps {
    private fun store(): PaymentCardStore? {
        val ctx = JobApp.context ?: return null
        return try { PaymentCardStore(MemoryDb(ctx)) } catch (e: Exception) { null }
    }
    override suspend fun publicCard(): PaymentCardPublic? = try { store()?.publicCard() } catch (e: Exception) { null }
    override suspend fun use(): PaymentUseResult {
        val ctx = JobApp.context ?: return PaymentUseResult(false, error = "Payment card is not available here.")
        val card = try { PaymentCardStore(MemoryDb(ctx)).card() } catch (e: Exception) { null }
            ?: return PaymentUseResult(false, error = BookingRules.PAYMENT_NO_CARD)
        val res = BrowserBridge.fillPaymentDetails(card)
        if (!res.ok || res.filled.isEmpty()) return PaymentUseResult(false, error = BookingRules.PAYMENT_FILL_FAILED)
        return PaymentUseResult(true, last4 = card.last4)
    }
}

/** Runs the agent's tools against memory, files, the in-app browser, notifications and Corbin. */
class ToolRunner(
    private val memory: MemoryService,
    private val files: FileStore,
    private val asker: suspend (String) -> String? = { AskBridge.ask(it) },
    private val notifier: suspend (String, String) -> String = { t, b -> NotifyBridge.notify(t, b) },
    private val sharer: suspend (File) -> String = { f -> ShareBridge.share(f) },
    private val picker: suspend () -> Attachment? = { AttachBridge.pickFile() },
    private val web: WebOps = BrowserWeb,
    private val team: TeamOps? = null,
    private val delegation: DelegationOps? = null,
    private val agentName: String = "main",
    private val depth: Int = 0,
    private val phone: PhoneOps = PhoneBridge,
    private val jobs: JobOps = JobBridge,
    private val timers: TimerOps = TimerBridge,
    private val clock: ClockAlarmOps = ClockAlarmBridge,
    private val background: Boolean = false,
    private val onFileMade: ((File) -> Unit)? = null,
    private val imageBytes: (suspend (String) -> ByteArray)? = null,
    private val imageEditBytes: (suspend (String, ByteArray, String, Int, Int) -> ByteArray)? = null,
    private val gmailOps: GmailOps = RealGmailOps,
    private val calendarOps: CalendarOps = RealCalendarOps,
    private val driveOps: DriveOps = RealDriveOps,
    private val contactOps: ContactOps = RealContactOps,
    private val automationOps: AutomationToolOps = RealAutomationOps,
    private val visionOps: VisionOps = RealVisionOps,
    private val skillOps: SkillOps = RealSkillOps,
    private val onSkillUsed: ((String) -> Unit)? = null,
    /** Adds one per-bot Library row: botId, kind, title, ref, preview, at. Null in pure tests and read-only helpers. */
    private val libraryAdd: ((Long, String, String, String, String, Long) -> Long)? = null,
    private val cloudOps: CloudOps? = null,
    private val lrwStore: LrwStore? = null,
    private val chatLabel: String = "Chat",
    private val incognito: () -> Boolean = { false },
    private val locationQuery: (String) -> String = { it },
    private val vaultOps: VaultToolOps = RealVaultToolOps,
    private val paymentOps: PaymentToolOps = RealPaymentToolOps,
    private val onBlocked: ((String) -> Unit)? = null,
    private val hasVision: () -> Boolean = { true },
    private val videoStart: (suspend (String, Int, String) -> VideoStartResult)? = null,
    private val connections: ConnectionsService? = null,
    /** Team runs pass the rule overlay (model and apps) for this bot so permissions apply without editing the bot. */
    private val permissionBot: Bot? = null,
    /** Team rules: tools for which this returns true always need an approval card and never auto-approve. */
    private val forceApproval: ((String) -> Boolean)? = null,
    /** Piece 77: peer lookup override for pure tests. Null uses the app database. */
    private val peerController: BotPeerController? = null,
    /** Piece 79: current user request text and chat key for the per-connector account picker. */
    private val userRequest: String = "",
    private val chatKey: String = "",
    /** Piece 79: test hook for the account list. Null reads the phone database. */
    private val accountsProvider: (() -> Map<String, ConnectorAccountList>)? = null,
    /** Piece 81: called when a model asks to send email/Slack/calendar or for a secret; becomes a waiting card. */
    private val onDraftCard: ((DraftCard) -> Unit)? = null,
    /** Piece 81: chat session that owns drafts made by this tool runner. 0 means the latest session. */
    private val draftSessionId: Long = 0L,
    /** Piece 82: one plain line from the real machine and job record. Null uses the app database. */
    private val machineAnswer: (() -> String)? = null
) {
    private val preApproved = mutableSetOf<String>()
    private fun permissionNow(): Bot? = permissionBot ?: memory.permissionBot()

    private fun teamApprovalRequest(call: ToolCall): ApprovalRequest {
        val t = call.name
        val cat = TeamAdminRules.approvalCategory(t)
        val action = when (cat) {
            "send" -> "Send with $t"
            "pay" -> "Pay with $t"
            "delete" -> "Delete with $t"
            else -> "Run $t"
        }
        val detail = call.args.toString().take(400)
        return ApprovalRequest(tool = t, action = action, target = "Team rule", detail = detail, argsJson = call.args.toString())
    }

    val webActionLog = mutableListOf<WebActionEntry>()
    private val webTyped = mutableListOf<WebActions.TypedValue>()
    private val webSignInUrls = mutableSetOf<String>()

    private fun logWeb(action: String, ok: Boolean, line: String, button: String = "", page: String = "") {
        val e = WebActionEntry(System.currentTimeMillis(), action, ok, line, button, page)
        webActionLog.add(e)
        WebActionJournal.add(e)
    }

    private suspend fun webSnapshot(): WebPageInfo? = try { web.snapshot() } catch (e: CancellationException) { throw e } catch (e: Exception) { null }

    private fun captchaLine(): String = WebActions.CAPTCHA_LINE

    private suspend fun vaultCanFillPage(snap: WebPageInfo): Boolean {
        if (incognito()) return false
        val bot = permissionNow() ?: return false
        if (!BotPermissions.toolAllowed(bot, "vault_use")) return false
        val use = try { vaultOps.find("", snap.url, bot.id) } catch (e: CancellationException) { throw e } catch (e: Exception) { null }
        val entry = use?.entry ?: return false
        return BotPermissions.vaultAllowed(bot, entry.id)
    }

    private suspend fun ensureWebSignIn(): Pair<Boolean, String?> {
        val snap = webSnapshot() ?: return Pair(false, null)
        if (WebActions.isCaptchaPage(snap)) return Pair(false, WebActions.CAPTCHA_LINE)
        if (!WebActions.signInNeeded(snap)) return Pair(false, null)
        if (vaultCanFillPage(snap)) return Pair(false, null)
        val key = snap.url.ifBlank { "page" }
        if (key in webSignInUrls) return Pair(false, null)
        webSignInUrls.add(key)
        logWeb("wait_for_sign_in", true, "waiting for Corbin to sign in", "", WebActions.pageNameFromUrl(key))
        val waited = try { web.askUserSignIn() } catch (e: CancellationException) { throw e } catch (e: Exception) { false }
        if (!waited) return Pair(false, "Error: this page needs a sign-in, and the browser card is not open for Corbin to take over. I stopped there.")
        logWeb("sign_in_done", true, "Corbin signed in", "", WebActions.pageNameFromUrl(key))
        return Pair(true, null)
    }

    private suspend fun webApprovalOrDeny(action: String, target: String, detail: WebActions.ActionDetail, what: String, a: JSONObject): ToolResult? {
        val page = detail.page ?: webSnapshot()
        val reason = WebActions.stopReason(action, target, detail.copy(page = page))
        if (reason.isEmpty()) return null
        val copy = WebActions.approvalDetails(action, target, page, webTyped.toList(), reason)
        val req = ApprovalRequest(
            tool = "web_action",
            action = copy.actionLine,
            target = copy.title,
            detail = copy.detail,
            argsJson = a.toString()
        )
        val allowed = try { requestApproval(req) } catch (e: CancellationException) { throw e } catch (e: Exception) { null }
        if (allowed == true) {
            logWeb(action, true, "approved: ${copy.what}", target, copy.title)
            return null
        }
        val line = if (allowed == false) "You said no, so I didn't $what." else "Error: approval is not available right now, so I didn't $what."
        logWeb(action, false, line, target, copy.title)
        return ToolResult(line, false)
    }

    private fun failing(tool: String, a: JSONObject, action: String, line: String, button: String = "", page: String = ""): ToolResult {
        val failText = "Error: $line"
        logWeb(action, false, failText, button, page)
        return ToolResult(failText, false)
    }

    private fun argMap(a: JSONObject): Map<String, String> {
        val out = HashMap<String, String>()
        for (k in a.keys()) {
            val v = a.opt(k) ?: continue
            if (v is String || v is Number || v is Boolean) out[k] = v.toString()
        }
        return out
    }
    /** Piece 61: budget chosen by the bot's planning step. */
    @Volatile var planSteps: Int = 0
    @Volatile var planHelpers: Int = -1
    @Volatile private var planSpawns: Int = 0

    /** Tags every approval with the bot and chat it came from (piece 47). */
    private fun tagApproval(req: ApprovalRequest): ApprovalRequest {
        val bot = permissionNow()
        return req.copy(
            botId = bot?.id ?: BotRules.ROOK_ID,
            botName = bot?.name?.ifBlank { "Rook" } ?: "Rook",
            chat = chatLabel.ifBlank { "Chat" }
        )
    }

    private suspend fun requestApproval(req: ApprovalRequest): Boolean? {
        val tagged = tagApproval(req)
        if (forceApproval?.invoke(tagged.tool) == true) {
            if (preApproved.remove(tagged.tool)) return true
            val gate = ApprovalBridge.gate
            return if (gate != null) gate.requestCard(tagged) else ApprovalBridge.request(tagged)
        }
        return ApprovalBridge.request(tagged)
    }

    private suspend fun decideApproval(req: ApprovalRequest): ApprovalDecision? {
        val tagged = tagApproval(req)
        if (forceApproval?.invoke(tagged.tool) == true) {
            if (preApproved.remove(tagged.tool)) return ApprovalDecision(true)
            val gate = ApprovalBridge.gate
            val ok = if (gate != null) gate.requestCard(tagged) else (ApprovalBridge.request(tagged) ?: false)
            return ApprovalDecision(ok)
        }
        return ApprovalBridge.decide(tagged)
    }

    private val lrwTools: LrwToolbox = LrwToolbox(
        store = lrwStore ?: LrwStore(java.io.File(files.docsDir.parentFile ?: files.docsDir, "lrw"), incognito),
        files = files,
        incognito = incognito,
        locationQuery = locationQuery,
        approve = { req -> requestApproval(req) },
        decide = { req -> decideApproval(req) },
        followUpAutoSend = { permissionNow()?.followUpAutoSend == true }
    )

    /** Clear line for chat, plus one run log row. No silent retry. */
    private fun blockedResult(line: String): ToolResult {
        try { JobApp.context?.let { MemoryDb(it).addAutoRunLog(System.currentTimeMillis(), BotPermissions.LOG_RULE, line, BotPermissions.LOG_OUTCOME) } } catch (e: Exception) { }
        try { onBlocked?.invoke(line) } catch (e: Exception) { }
        return ToolResult(line, false)
    }

    suspend fun run(call: ToolCall): ToolResult {
        val a = call.args
        return try {
            val bot = permissionNow()
            BotPermissions.blockedLine(bot, call.name)?.let { return blockedResult(it) }
            if (call.name == "which_machine") {
                val line = try { machineAnswer?.invoke() } catch (e: Exception) { null }
                    ?: try { JobApp.context?.let { c -> MachineRuntime.answerFor(c, MemoryDb(c)) } } catch (e: Exception) { null }
                    ?: "No job has run yet."
                return ToolResult(line, true)
            }
            // Piece 81: outbound content never leaves from a model call. Hold it as a waiting card.
            val draftNow = System.currentTimeMillis()
            val draftBotId = bot?.id ?: BotRules.ROOK_ID
            val draftId = "draft-" + java.util.UUID.randomUUID().toString().replace("-", "").take(16)
            if (DraftCards.isOutboundTool(call.name)) {
                val badDraft = DraftCards.validationError(call.name, a)
                if (badDraft != null) return ToolResult("Error: $badDraft", false)
                val card = DraftCards.fromToolCall(draftId, draftBotId, draftSessionId, call.name, a, draftNow, raw = call.name + " " + a.toString())
                if (card != null) {
                    try { onDraftCard?.invoke(card) } catch (e: Exception) { }
                    return ToolResult(DraftCards.WAITING_LINE, false)
                }
            }
            if (DraftCards.isSecretCall(call.name, a)) {
                val card = DraftCards.secretFromCall(draftId, draftBotId, draftSessionId, call.name, a, draftNow, raw = call.name)
                try { onDraftCard?.invoke(card) } catch (e: Exception) { }
                return ToolResult(DraftCards.SECRET_WAITING_LINE, false)
            }
            if (forceApproval?.invoke(call.name) == true) {
                val req = teamApprovalRequest(call)
                val tagged = tagApproval(req)
                val ok = try { ApprovalBridge.gate?.requestCard(tagged) ?: false } catch (e: CancellationException) { throw e } catch (e: Exception) { false }
                if (!ok) return ToolResult("Denied: cancelled — ${req.action}.", false)
                preApproved.add(call.name)
            }
            if (background && call.name in BACKGROUND_BLOCKED) {
                val why = if (call.name == "make_file") {
                    "Error: make_file is not allowed in a scheduled job. A file made with the app closed cannot be handed to Corbin. Use make_file in chat instead."
                } else {
                    "Error: ${call.name} is not allowed in a scheduled job. A scheduled job may use web, memory and readable file tools only; it may not use screen control, the microphone or the chat."
                }
                return ToolResult(why, false)
            }
            if (lrwTools.handles(call.name)) {
                val r = lrwTools.run(call)
                if (r != null) return r
            }
            if (ConnectionRules.TOOL_NAMES.contains(call.name)) {
                val svc = connections ?: ConnectionsRuntime.service()
                return svc.runTool(call.name, a, { req -> requestApproval(req) }, incognito())
            }
            if (call.name in setOf("read_page", "describe_screen", "click", "type_into", "select_option", "toggle_checkbox", "scroll", "wait_for", "go_back", "screenshot")) {
                return runWebAction(call.name, a)
            }
            when (call.name) {
                "open_url" -> openUrl(a.optString("url", ""))
                "read_page" -> {
                    val r = webResult(web.readPage())
                    val low = r.text.lowercase()
                    if (r.ok && (Consent.looksLikeConsentWall(r.text) || low.contains("we value your privacy"))) {
                        ToolResult("Error: could not read the page, consent wall. I skipped it and did not use it as a source.", false)
                    } else r
                }
                "plan_run" -> {
                    val helpers = (if (a.has("helpers")) a.optInt("helpers", 3) else a.optInt("helper_count", 3)).coerceIn(0, 6)
                    val steps = (if (a.has("steps")) a.optInt("steps", 12) else a.optInt("step_count", 12)).coerceIn(4, 30)
                    planHelpers = helpers
                    planSteps = steps
                    planSpawns = 0
                    ToolResult("Plan saved: up to $helpers helper attempt${if (helpers == 1) "" else "s"} and $steps steps. Start now. When the answer is ready, call final_answer with the finished answer.", true)
                }
                "final_answer" -> {
                    val text = a.optString("text", a.optString("answer", a.optString("final", ""))).trim()
                    if (text.isEmpty()) ToolResult("Error: final_answer needs text.", false) else ToolResult(text, true)
                }
                "click" -> {
                    val t = a.optString("target", a.optString("text", "")).trim()
                    if (t.isEmpty()) ToolResult("Error: click needs a target (link or button text, label or id).", false)
                    else webResult(web.click(t))
                }
                "type_into" -> {
                    val field = a.optString("field", a.optString("name", "")).trim()
                    val text = a.optString("text", "")
                    if (field.isEmpty()) ToolResult("Error: type_into needs a field (label, name or id) and text.", false)
                    else webResult(web.typeInto(field, text))
                }
                "scroll" -> webResult(web.scroll(a.optString("direction", "down")))
                "wait_for" -> {
                    val text = a.optString("text", "").trim().takeIf { it.isNotEmpty() }
                    val ms = if (a.has("ms")) a.optLong("ms", 0L).coerceIn(0L, 10_000L) else null
                    if (text == null && ms == null) ToolResult("Error: wait_for needs text or ms.", false)
                    else webResult(web.waitFor(ms, text))
                }
                "go_back" -> webResult(web.goBack())
                "describe_screen" -> webResult(web.describe())
                "upload_file" -> {
                    val path = a.optString("path", a.optString("name", "")).trim()
                    val field = a.optString("field", "").trim()
                    if (path.isEmpty()) {
                        ToolResult("Error: upload_file needs a path (file name) from write_file or list_files.", false)
                    } else {
                        val clean = files.sanitize(path)
                        val file = if (clean != null) files.find(clean) else null
                        if (file == null) ToolResult("Error: no file named $path. Use write_file or list_files first.", false)
                        else webResult(web.uploadFile(field, file))
                    }
                }
                "spawn_agent" -> {
                    val name = a.optString("name", "").trim()
                    val brief = a.optString("brief", "").trim()
                    if (name.isEmpty() || brief.isEmpty()) {
                        ToolResult("Error: spawn_agent needs name and brief.", false)
                    } else if (depth >= AgentTeam.MAX_DEPTH) {
                        ToolResult("Error: helper depth limit reached (max ${AgentTeam.MAX_DEPTH} levels). A helper at this level cannot spawn more helpers.", false)
                    } else if (team == null) {
                        helperFallback("Helpers are not available here.")
                    } else if (planHelpers >= 0 && planSpawns >= planHelpers) {
                        ToolResult("Error: the plan allows $planHelpers helper attempt${if (planHelpers == 1) "" else "s"} and they are all used. Continue with the findings you have and call final_answer.", false)
                    } else {
                        val r = team.spawn(agentName, depth, name, brief)
                        if (!r.startsWith("Error") && planHelpers >= 0) planSpawns++
                        ToolResult(r, !r.startsWith("Error"))
                    }
                }
                "send_message" -> {
                    val to = a.optString("agent", a.optString("to", "")).trim()
                    val text = a.optString("text", "").trim()
                    if (to.isEmpty() || text.isEmpty()) {
                        ToolResult("Error: send_message needs agent and text.", false)
                    } else if (team == null) {
                        helperFallback("Helpers are not available here.")
                    } else {
                        val r = team.send(agentName, to, text)
                        ToolResult(r, !r.startsWith("Error"))
                    }
                }
                "read_inbox" -> {
                    if (team == null) {
                        helperFallback("Helpers are not available here.")
                    } else {
                        val wait = if (a.has("wait_ms")) a.optLong("wait_ms", 0L).coerceIn(0L, 15_000L) else 0L
                        val r = team.readInbox(agentName, wait)
                        ToolResult(r, !r.startsWith("Error"))
                    }
                }
                "peer_bot" -> {
                    if (memory.isIncognito()) {
                        ToolResult(BotPeerRules.ABL_OFF, false)
                    } else {
                        val controller = peerController ?: JobApp.context?.let { c ->
                            BotPeerController(DbBotPeerStore(MemoryDb(c)), incognito = { memory.isIncognito() })
                        }
                        if (controller == null) {
                            ToolResult("I can't see other bots here. Nothing was read.", false)
                        } else {
                            val action = a.optString("action", "").trim().lowercase()
                            val wanted = a.optString("bot", a.optString("name", a.optString("target", ""))).trim()
                            val callerId = permissionNow()?.id ?: memory.botId
                            val r = if (action == "list" || (action.isEmpty() && wanted.isEmpty())) controller.list(callerId) else controller.read(callerId, wanted)
                            ToolResult(r.text, r.ok)
                        }
                    }
                }
                "delegate_to_bot" -> {
                    if (memory.isIncognito()) {
                        ToolResult("Error: delegation is off in Abliterated mode. Nothing was handed out.", false)
                    } else if (delegation == null) {
                        helperFallback("Bot delegation is not available here.")
                    } else {
                        val bot = a.optString("bot", a.optString("name", a.optString("agent", a.optString("to", "")))).trim()
                        val task = a.optString("task", a.optString("brief", "")).trim()
                        if (bot.isEmpty()) ToolResult("Error: say which bot should take the piece (bot name or id).", false)
                        else if (task.isEmpty()) ToolResult("Error: say what the piece is in plain words (task).", false)
                        else {
                            val text = a.optString("text", a.optString("input", a.optString("context", a.optString("notes", ""))))
                            val files = DelegationRules.filesFrom(a)
                            val wait = if (a.has("wait")) a.optBoolean("wait", true) else true
                            val parent = a.optString("parent_id", a.optString("parentId", ""))
                            val r = delegation.delegate(bot, task, text, files, wait, parent)
                            if (r.startsWith("Error: no active bot named")) {
                                val who = Regex("no active bot named \"([^\"]+)\"", RegexOption.IGNORE_CASE).find(r)?.groupValues?.getOrNull(1) ?: "that bot"
                                helperFallback("No active helper bot named \"$who\" is available.")
                            } else ToolResult(r, !r.startsWith("Error"))
                        }
                    }
                }
                "join_delegations" -> {
                    if (memory.isIncognito()) {
                        ToolResult("Error: delegation is off in Abliterated mode. Nothing was joined.", false)
                    } else if (delegation == null) {
                        helperFallback("Bot delegation is not available here.")
                    } else {
                        val ids = mutableListOf<String>()
                        val arr = a.optJSONArray("ids")
                        if (arr != null) {
                            for (i in 0 until arr.length()) arr.optString(i).trim().takeIf { it.isNotEmpty() }?.let { ids.add(it) }
                        } else {
                            a.optString("ids", "").split(",").map { it.trim() }.filter { it.isNotEmpty() }.forEach { ids.add(it) }
                        }
                        val waitMs = if (a.has("wait_ms")) a.optLong("wait_ms", DelegationRules.JOIN_TIMEOUT_MS).coerceIn(0L, 120_000L) else DelegationRules.JOIN_TIMEOUT_MS
                        val r = delegation.join(ids, waitMs)
                        ToolResult(r, !r.startsWith("Error"))
                    }
                }
                "use_skill" -> {
                    val name = a.optString("name", a.optString("skill", "")).trim()
                    if (name.isEmpty()) {
                        ToolResult("Error: use_skill needs a skill name.", false)
                    } else if (memory.isIncognito()) {
                        ToolResult("Skills are off in Abliterated mode. Nothing is read or written.", false)
                    } else {
                        val list = skillOps.list(memory.botId)
                        val skill = SkillRules.match(list, name)
                        if (skill == null) {
                            val names = if (list.isEmpty()) "none saved" else list.joinToString(", ") { it.name }
                            ToolResult("Error: no skill named '$name'. Skills for this bot: $names.", false)
                        } else {
                            onSkillUsed?.invoke(skill.name)
                            ToolResult(SkillRules.formatForTurn(skill), true)
                        }
                    }
                }
                "save_skill" -> {
                    val name = a.optString("name", "").trim()
                    val whenToUse = a.optString("when", a.optString("when_to_use", "")).trim()
                    val steps = a.optString("steps", "").trim()
                    if (memory.isIncognito()) {
                        ToolResult("Not saved: Abliterated mode writes nothing to any bot's skills.", false)
                    } else {
                        val r = skillOps.save(memory.botId, name, whenToUse, steps)
                        ToolResult(r, !r.startsWith("Error"))
                    }
                }
                "list_skills" -> {
                    if (memory.isIncognito()) {
                        ToolResult("Skills are off in Abliterated mode. Nothing is read or written.", false)
                    } else {
                        val list = skillOps.list(memory.botId)
                        val r = if (list.isEmpty()) "No skills saved for this bot."
                        else list.joinToString("\n") { "- ${it.name}: ${it.whenToUse}" }
                        ToolResult(r, true)
                    }
                }
                "remember" -> {
                    val r = memory.remember(a.optString("text", ""))
                    ToolResult(r, !r.startsWith("Nothing") && !r.startsWith("Not saved"))
                }
                "recall" -> {
                    val r = memory.recallText(a.optString("query", ""))
                    ToolResult(r, true)
                }
                "save_result" -> {
                    val text = a.optString("text", a.optString("result", "")).trim()
                    val rawTitle = a.optString("title", "").trim()
                    if (text.isEmpty()) {
                        ToolResult("Error: save_result needs text.", false)
                    } else if (memory.isIncognito()) {
                        ToolResult("Not saved: Abliterated mode records nothing in any bot's Library.", false)
                    } else {
                        val adder = libraryAdd
                        if (adder == null) {
                            ToolResult("Error: the Library is not available here.", false)
                        } else {
                            val title = rawTitle.ifBlank { LibraryRules.titleFromText(text) }
                            adder(memory.botId, LibraryRules.RESULT, title, text, LibraryRules.previewLine(text), System.currentTimeMillis())
                            try { SyncHooks.saved() } catch (e: Exception) { }
                            ToolResult("Saved result \"$title\" in this bot's Library.", true)
                        }
                    }
                }
                "make_file" -> {
                    val name = a.optString("name", a.optString("file", "")).trim()
                    val format = a.optString("format", a.optString("type", "")).trim()
                    val rawContent = a.opt("content")
                    val content = when (rawContent) {
                        null -> ""
                        is String -> rawContent
                        else -> rawContent.toString()
                    }
                    if (name.isEmpty() || format.isEmpty()) {
                        ToolResult("Error: make_file needs name, format (pdf, docx, csv, txt, md, xlsx or pptx) and content.", false)
                    } else {
                        val made = withContext(Dispatchers.IO) { files.makeFile(name, format, content) }
                        if (made.ok && made.file != null) {
                            try {
                                onFileMade?.invoke(made.file)
                            } catch (e: Exception) {
                            }
                        }
                        ToolResult(made.message, made.ok)
                    }
                }
                "make_video" -> {
                    val prompt = a.optString("prompt", a.optString("text", a.optString("description", ""))).trim()
                    if (prompt.isEmpty()) {
                        ToolResult(VideoRules.NO_PROMPT, false)
                    } else {
                        val secs = a.optInt("seconds", a.optInt("length", a.optInt("duration", 5))).let { if (it > 0) it else a.optString("seconds", "5").toIntOrNull() ?: 5 }
                        val source = a.optString("source", a.optString("image", "")).trim()
                        val fn = videoStart
                        if (fn == null) ToolResult(VideoRules.NO_PROVIDER, false)
                        else {
                            val r = fn(prompt, secs, source)
                            ToolResult(r.text, r.ok)
                        }
                    }
                }
                "make_image" -> {
                    val prompt = a.optString("prompt", a.optString("text", a.optString("description", ""))).trim()
                    val rawName = a.optString("name", a.optString("file", "")).trim()
                    val sourceRaw = a.optString("source", a.optString("image", "")).trim()
                    if (prompt.isEmpty()) {
                        ToolResult("Error: make_image needs a prompt that describes the picture, or an edit instruction with a source picture.", false)
                    } else {
                        val isEdit = sourceRaw.isNotEmpty()
                        val (width, height) = ImageRequests.sizeFor(prompt)
                        val verb = if (isEdit) "edit" else "make"
                        val step = if (isEdit) "image edit" else "image generation"
                        var sourceFile: File? = null
                        var sourceMime = ""
                        if (isEdit) {
                            val clean = files.sanitize(sourceRaw)
                            sourceFile = if (clean != null) files.find(clean) else null
                            val ext = sourceFile?.extension?.lowercase(java.util.Locale.US).orEmpty()
                            if (sourceFile == null) {
                                return ToolResult("Error: could not edit the picture. Failing step: source picture. No file named $sourceRaw in Rook's files folder. Use list_files to see what exists.", false)
                            }
                            if (ext !in setOf("png", "jpg", "jpeg", "webp", "gif", "bmp")) {
                                return ToolResult("Error: could not edit the picture. Failing step: source picture. $sourceRaw is not a picture file.", false)
                            }
                            sourceMime = ImageGen.mimeForName(sourceRaw)
                        }
                        val bytes = try {
                            withContext(Dispatchers.IO) {
                                if (isEdit) {
                                    val src = sourceFile!!.readBytes()
                                    if (src.isEmpty()) throw ModelException("That source picture is empty.")
                                    if (src.size > 8 * 1024 * 1024) throw ModelException("That source picture is too large to edit (over 8 MB).")
                                    if (imageEditBytes != null) imageEditBytes.invoke(prompt, src, sourceMime, width, height)
                                    else ImageGen.edit(prompt, src, sourceMime, width, height)
                                } else if (imageBytes != null) {
                                    imageBytes.invoke(prompt)
                                } else {
                                    ImageGen.fetch(prompt, width = width, height = height)
                                }
                            }
                        } catch (e: CancellationException) {
                            throw e
                        } catch (e: Exception) {
                            if (e.message == ImageGen.REFUSED_LINE) return ToolResult(ImageGen.REFUSED_LINE, false)
                            return ToolResult("Error: could not $verb the picture. Failing step: $step. ${e.message ?: "unknown error"}", false)
                        }
                        val defaultName = ImageRequests.fileNameFor(prompt, isEdit, sourceFile?.name)
                        val made = withContext(Dispatchers.IO) { files.saveImageBytes(rawName.ifBlank { defaultName }, bytes) }
                        if (made.ok && made.file != null) {
                            try {
                                onFileMade?.invoke(made.file)
                            } catch (e: Exception) {
                            }
                        }
                        ToolResult(made.message, made.ok)
                    }
                }
                "write_file" -> {
                    val r = files.write(a.optString("name", ""), a.optString("text", ""))
                    ToolResult(r, !r.startsWith("Error"))
                }
                "list_files" -> ToolResult(files.list(), true)
                "share_file" -> shareFile(a.optString("name", ""))
                "attach_files" -> attachFiles()
                "notify" -> {
                    val r = notifier(a.optString("title", "Rook"), a.optString("text", ""))
                    ToolResult(r, !r.startsWith("Notification permission") && !r.startsWith("Notifications are not"))
                }
                "ask_secret" -> ToolResult(DraftCards.SECRET_WAITING_LINE, false)
                "ask" -> {
                    val q = a.optString("text", "").trim()
                    if (q.isEmpty()) {
                        ToolResult("Error: ask needs a text argument.", false)
                    } else {
                        val ans = asker(q)
                        if (ans == null) ToolResult("Corbin did not answer.", false)
                        else ToolResult("Corbin answered: $ans", true)
                    }
                }
                "read_screen" -> phoneResult(phone.readScreen())
                "tap_text" -> {
                    val t = a.optString("text", "").trim()
                    if (t.isEmpty()) ToolResult("Error: tap_text needs text to tap.", false)
                    else phoneResult(phone.tapText(t))
                }
                "tap_xy" -> {
                    val x = intArg(a, "x")
                    val y = intArg(a, "y")
                    if (x == null || y == null) ToolResult("Error: tap_xy needs x and y as numbers.", false)
                    else phoneResult(phone.tapXy(x, y))
                }
                "swipe" -> {
                    val dir = a.optString("direction", "").trim()
                    if (dir.isEmpty()) ToolResult("Error: swipe needs a direction (up, down, left or right).", false)
                    else phoneResult(phone.swipe(dir))
                }
                "back" -> phoneResult(phone.back())
                "home" -> phoneResult(phone.home())
                "recents" -> phoneResult(phone.recents())
                "open_app" -> {
                    val name = a.optString("name", "").trim()
                    if (name.isEmpty()) ToolResult("Error: open_app needs an app name.", false)
                    else phoneResult(phone.openApp(name))
                }
                "schedule_job" -> {
                    val whenText = a.optString("when", a.optString("time", "")).trim()
                    val what = a.optString("what", "").trim()
                    if (whenText.isEmpty() || what.isEmpty()) {
                        ToolResult("Error: schedule_job needs when (for example \"in 20 minutes\") and what (a plain instruction).", false)
                    } else if (memory.isIncognito()) {
                        ToolResult("Not scheduled: Abliterated mode never schedules a job and never writes one.", false)
                    } else {
                        val r = jobs.schedule(whenText, what)
                        ToolResult(r, r.startsWith("Scheduled ") || r.startsWith("Not scheduled") == false && !r.startsWith("Error") && !r.startsWith("You already"))
                    }
                }
                "set_clock_alarm" -> {
                    when (val p = ClockAlarmRules.parseArgs(a)) {
                        is ClockParse.Ask -> ToolResult(p.question, false)
                        is ClockParse.Ok -> {
                            val r = clock.set(p.request, memory.isIncognito())
                            ToolResult(r.text, r.ok)
                        }
                    }
                }
                "set_timer", "add_timer" -> {
                    val whenText = a.optString("when", a.optString("time", "")).trim()
                    val what = a.optString("what", a.optString("text", a.optString("message", ""))).trim()
                    if (whenText.isEmpty() || what.isEmpty()) {
                        ToolResult("Error: set_timer needs when (for example \"at 3pm\" or \"in 20 minutes\") and what (the reminder text).", false)
                    } else if (memory.isIncognito()) {
                        ToolResult("Not saved: Abliterated mode never sets timers. Switch to Normal to set one.", false)
                    } else {
                        val r = timers.add(whenText, what)
                        ToolResult(r, !r.startsWith("Error") && !r.startsWith("Not saved"))
                    }
                }
                "list_timers" -> {
                    val r = timers.list()
                    ToolResult(r, !r.startsWith("Error"))
                }
                "cancel_timer", "delete_timer" -> {
                    val arg = a.optString("id", a.optString("name", a.optString("text", a.optString("timer", "")))).trim()
                    if (arg.isEmpty()) {
                        ToolResult("Error: cancel_timer needs the timer id, for example 3.", false)
                    } else if (memory.isIncognito()) {
                        ToolResult("Abliterated mode: nothing changed. Timers are off in Abliterated mode.", false)
                    } else {
                        val r = timers.cancel(arg)
                        ToolResult(r, !r.startsWith("Error"))
                    }
                }
                "set_alarm" -> {
                    val whenText = a.optString("when", a.optString("time", "")).trim()
                    val what = a.optString("what", a.optString("label", "")).trim()
                    val type = a.optString("type", "alarm").trim().lowercase()
                    val bot = a.optString("bot", "").trim()
                    if (whenText.isEmpty()) {
                        ToolResult("Error: set_alarm needs when (for example \"at 7:00 am\" or \"in 20 minutes\").", false)
                    } else {
                        val ctx = JobApp.context
                        if (ctx == null) ToolResult("Error: alarms are not ready yet.", false)
                        else {
                            val r = AlarmBridgeTools.set(ctx, whenText, what, type, bot)
                            ToolResult(r, !r.startsWith("Error") && !r.startsWith("Not saved"))
                        }
                    }
                }
                "list_alarms" -> {
                    val ctx = JobApp.context
                    if (ctx == null) ToolResult("Error: alarms are not ready yet.", false)
                    else {
                        val r = AlarmBridgeTools.list(ctx)
                        ToolResult(r, !r.startsWith("Error"))
                    }
                }
                "cancel_alarm" -> {
                    val id = a.optString("id", a.optString("number", "")).trim().toLongOrNull()
                    val ctx = JobApp.context
                    if (id == null) ToolResult("Error: cancel_alarm needs the alarm id, for example 3.", false)
                    else if (ctx == null) ToolResult("Error: alarms are not ready yet.", false)
                    else {
                        val r = AlarmBridgeTools.cancel(ctx, id)
                        ToolResult(r, !r.startsWith("Error"))
                    }
                }
                "read_sheet" -> {
                    val name = a.optString("name", a.optString("file", "")).trim()
                    if (name.isEmpty()) ToolResult("Error: read_sheet needs a file name, for example book.xlsx.", false)
                    else {
                        val clean = files.sanitize(name)
                        val file = if (clean != null) files.find(clean) else null
                        if (file == null) ToolResult("Error: no file named $name in Rook's files folder. Use list_files to see what exists.", false)
                        else {
                            try {
                                val ext = file.extension.lowercase(java.util.Locale.US)
                                if (ext == "json" || ext == "yaml" || ext == "yml" || ext == "pptx") {
                                    val parsed = withContext(Dispatchers.IO) { DataReaders.readFile(file) }
                                    ToolResult("File: ${file.name}\n${parsed.summary}\n${parsed.text.take(14000)}", true)
                                } else {
                                    val sheets = withContext(Dispatchers.IO) { SheetReader.readFile(file) }
                                    val maxRows = intArg(a, "max_rows") ?: SheetReader.PREVIEW_ROWS
                                    val text = sheets.joinToString("\n\n") { sh ->
                                        "Sheet: ${sh.name} (${SheetReader.dimensions(sh.rows)})\n" + SheetReader.toMarkdown(sh.rows, maxRows.coerceIn(1, 100))
                                    }.take(14000)
                                    ToolResult("File: ${file.name}\n${DataReaders.summaryRows(sheets)}\n$text", true)
                                }
                            } catch (e: Exception) {
                                ToolResult("Error: ${e.message ?: "could not read that sheet"}", false)
                            }
                        }
                    }
                }
                "summarize_sheet" -> {
                    val name = a.optString("name", a.optString("file", "")).trim()
                    if (name.isEmpty()) ToolResult("Error: summarize_sheet needs a file name, for example book.xlsx.", false)
                    else if (memory.isIncognito()) ToolResult("Error: Sheet summary uses the Normal mode model. Switch to Normal mode, or use read_sheet to read the table here.", false)
                    else {
                        val clean = files.sanitize(name)
                        val file = if (clean != null) files.find(clean) else null
                        if (file == null) ToolResult("Error: no file named $name in Rook's files folder. Use list_files to see what exists.", false)
                        else {
                            val r = visionOps.summarizeSheet(file)
                            ToolResult(r, !r.startsWith("Error"))
                        }
                    }
                }
                "read_image" -> {
                    val name = a.optString("name", a.optString("file", "")).trim()
                    if (name.isEmpty()) ToolResult("Error: read_image needs a picture file name from Rook's files folder or the chat attachment.", false)
                    else {
                        val clean = files.sanitize(name)
                        val file = if (clean != null) files.find(clean) else null
                        if (file == null) ToolResult("Error: no picture named $name in Rook's files folder. Use list_files to see what exists.", false)
                        else {
                            val q = a.optString("question", "").trim().ifEmpty {
                                "Describe what is really in this picture for Corbin. Say what objects, people, text or scene you see."
                            }
                            val r = visionOps.readImage(file, q)
                            ToolResult(r, !r.startsWith("Error"))
                        }
                    }
                }
                "extract_text" -> {
                    val name = a.optString("name", a.optString("file", "")).trim()
                    if (name.isEmpty()) ToolResult("Error: extract_text needs a picture or screenshot file name from Rook's files folder.", false)
                    else {
                        val clean = files.sanitize(name)
                        val file = if (clean != null) files.find(clean) else null
                        if (file == null) ToolResult("Error: no picture named $name in Rook's files folder. Use list_files to see what exists.", false)
                        else {
                            val r = visionOps.extractText(file)
                            ToolResult(r, !r.startsWith("Error"))
                        }
                    }
                }
                "drive_list" -> {
                    val (acct, err) = pickConnectorAccount("drive"); if (err != null) return err
                    val r = driveOps.listFolderFor(acct?.address.orEmpty(), a.optString("folder", "").trim())
                    ToolResult(withSource("drive", acct, r), !r.startsWith("Error"))
                }
                "drive_search" -> {
                    val name = a.optString("name", "").trim()
                    if (name.isEmpty()) ToolResult("Error: drive_search needs a name.", false)
                    else {
                        val (acct, err) = pickConnectorAccount("drive"); if (err != null) return err
                        val r = driveOps.searchFor(acct?.address.orEmpty(), name)
                        ToolResult(withSource("drive", acct, r), !r.startsWith("Error"))
                    }
                }
                "drive_read" -> {
                    val id = a.optString("id", "").trim()
                    if (id.isEmpty()) ToolResult("Error: drive_read needs a file id from drive_list or drive_search.", false)
                    else {
                        val (acct, err) = pickConnectorAccount("drive"); if (err != null) return err
                        val r = driveOps.readTextFor(acct?.address.orEmpty(), id)
                        ToolResult(withSource("drive", acct, r), !r.startsWith("Error"))
                    }
                }
                "drive_download" -> {
                    val id = a.optString("id", "").trim()
                    if (id.isEmpty()) ToolResult("Error: drive_download needs a file id.", false)
                    else {
                        val (acct, err) = pickConnectorAccount("drive"); if (err != null) return err
                        try {
                            val (name, bytes) = driveOps.downloadFor(acct?.address.orEmpty(), id)
                            val made = files.saveSharedBytes(name, bytes)
                            if (made.ok && made.file != null) {
                                try { onFileMade?.invoke(made.file) } catch (e: Exception) { }
                                ToolResult(withSource("drive", acct, "Saved ${made.file.name} (${bytes.size} bytes) to Rook's Files."), true)
                            } else ToolResult(made.message, false)
                        } catch (e: Exception) {
                            ToolResult("Error: ${e.message ?: "Could not download that Drive file."}", false)
                        }
                    }
                }
                "drive_upload" -> {
                    val name = a.optString("name", "").trim()
                    val file = files.find(name)
                    if (file == null) ToolResult("Error: no file named $name in Rook's files folder.", false)
                    else if (memory.isIncognito()) ToolResult("Not uploaded: Abliterated mode never writes to Google Drive.", false)
                    else {
                        val (acct, err) = pickConnectorAccount("drive"); if (err != null) return err
                        val label = acct?.let { ConnectorAccounts.display(it) } ?: "Google Drive"
                        val bytes = withContext(Dispatchers.IO) { file.readBytes() }
                        if (bytes.size > 25 * 1024 * 1024) ToolResult("Error: that file is too large to upload (over 25 MB).", false)
                        else {
                            val req = ApprovalRequest("drive_upload", "Upload a file to Google Drive", file.name, "${bytes.size} bytes · $label", a.toString())
                            val gate = requestApproval(req)
                            val allowed = if (gate != null) gate else isConfirmed(asker("Upload ${file.name} to Google Drive account $label? Reply YES to upload, or NO to cancel."))
                            if (!allowed) ToolResult("Denied: file not uploaded to Google Drive.", false)
                            else {
                                val r = driveOps.uploadFor(acct?.address.orEmpty(), file.name, bytes)
                                ToolResult(withSource("drive", acct, r), !r.startsWith("Error"))
                            }
                        }
                    }
                }
                "drive_create_folder" -> {
                    val name = a.optString("name", "").trim()
                    if (name.isEmpty()) ToolResult("Error: drive_create_folder needs a folder name.", false)
                    else if (memory.isIncognito()) ToolResult("Not created: Abliterated mode never writes to Google Drive.", false)
                    else {
                        val (acct, err) = pickConnectorAccount("drive"); if (err != null) return err
                        val label = acct?.let { ConnectorAccounts.display(it) } ?: "Google Drive"
                        val req = ApprovalRequest("drive_create_folder", "Create a Google Drive folder", name, "New folder in $label", a.toString())
                        val gate = requestApproval(req)
                        val allowed = if (gate != null) gate else isConfirmed(asker("Create the Google Drive folder \"$name\" in $label? Reply YES to create, or NO to cancel."))
                        if (!allowed) ToolResult("Denied: Google Drive folder not created.", false)
                        else {
                            val r = driveOps.createFolderFor(acct?.address.orEmpty(), name)
                            ToolResult(withSource("drive", acct, r), !r.startsWith("Error"))
                        }
                    }
                }
                "drive_share_link" -> {
                    val id = a.optString("id", "").trim()
                    if (id.isEmpty()) ToolResult("Error: drive_share_link needs a file id.", false)
                    else {
                        val (acct, err) = pickConnectorAccount("drive"); if (err != null) return err
                        val r = driveOps.shareLinkFor(acct?.address.orEmpty(), id)
                        ToolResult(withSource("drive", acct, r), !r.startsWith("Error"))
                    }
                }
                "gmail_search" -> {
                    val (acct, err) = pickConnectorAccount("gmail"); if (err != null) return err
                    val r = gmailOps.searchFor(acct?.address.orEmpty(), a.optString("query", "").trim(), (intArg(a, "max") ?: 8).coerceIn(1, 20))
                    ToolResult(withSource("gmail", acct, r), !r.startsWith("Error"))
                }
                "gmail_read" -> {
                    val id = a.optString("id", "").trim()
                    if (id.isEmpty()) ToolResult("Error: gmail_read needs a message id from gmail_search.", false)
                    else {
                        val (acct, err) = pickConnectorAccount("gmail"); if (err != null) return err
                        val r = gmailOps.readFor(acct?.address.orEmpty(), id)
                        ToolResult(withSource("gmail", acct, r), !r.startsWith("Error"))
                    }
                }
                "gmail_send" -> {
                    val to = a.optString("to", "").trim()
                    val subject = a.optString("subject", "").trim()
                    val body = a.optString("body", a.optString("text", "")).trim()
                    val bad = GmailRules.validateDraft(to, subject, body)
                    if (bad != null) ToolResult("Error: $bad", false)
                    else {
                        val (acct, err) = pickConnectorAccount("gmail"); if (err != null) return err
                        val label = acct?.let { ConnectorAccounts.display(it) } ?: "Gmail"
                        val preview = GmailRules.draftPreview(to, subject, body) + "\nFrom Gmail account: " + label
                        val baseReq = ApprovalTexts.email(to, subject, body, a.toString())
                        val req = baseReq.copy(detail = baseReq.detail + "\nFrom Gmail account: " + label)
                        val decision = decideApproval(req)
                        val gate = decision?.allowed
                        val allowed = if (gate != null) gate else isConfirmed(asker("Send this email from Gmail account $label? Reply YES to send, or NO to cancel.\n\n$preview"))
                        if (!allowed) {
                            val msg = when {
                                decision?.rule?.isNotBlank() == true -> AutoReviewRules.denyLine(decision.rule, "email not sent.")
                                gate != null -> "Denied: email not sent. Corbin cancelled the approval card."
                                else -> "Not sent: Corbin did not confirm the email draft."
                            }
                            ToolResult(msg, false)
                        } else {
                            val r = gmailOps.sendFor(acct?.address.orEmpty(), to, subject, body)
                            ToolResult(withSource("gmail", acct, r), !r.startsWith("Error"))
                        }
                    }
                }
                "gmail_draft" -> {
                    val to = a.optString("to", "").trim()
                    val subject = a.optString("subject", "").trim()
                    val body = a.optString("body", a.optString("text", "")).trim()
                    val bad = GmailRules.validateDraft(to, subject, body)
                    if (bad != null) ToolResult("Error: $bad", false)
                    else {
                        val (acct, err) = pickConnectorAccount("gmail"); if (err != null) return err
                        val r = gmailOps.draftFor(acct?.address.orEmpty(), to, subject, body)
                        ToolResult(withSource("gmail", acct, r), !r.startsWith("Error"))
                    }
                }
                "calendar_list" -> {
                    val r = calendarOps.phoneList(intArg(a, "days") ?: 7)
                    ToolResult(r, !r.startsWith("Error"))
                }
                "calendar_create" -> {
                    val title = a.optString("title", "").trim()
                    val startRaw = a.optString("start", "")
                    val endRaw = a.optString("end", "")
                    val startMs = CalendarRules.parseDateTime(startRaw)
                    val endMs = CalendarRules.parseDateTime(endRaw)
                    val err = CalendarRules.validate(title, startMs, endMs, startRaw, endRaw)
                    if (err != null) ToolResult("Error: $err", false)
                    else {
                        val gate = requestApproval(ApprovalTexts.calendarEvent("calendar_create", "Create calendar event: $title", title, "$startRaw to $endRaw", a.toString()))
                        if (gate == false) ToolResult("Denied: calendar event not created.", false)
                        else {
                            val r = calendarOps.phoneCreate(title, startMs!!, endMs!!, a.optString("location", ""), a.optString("description", ""))
                            ToolResult(r, !r.startsWith("Error"))
                        }
                    }
                }
                "calendar_update" -> {
                    val id = a.optLong("id", -1L)
                    val title = a.optString("title", "").trim()
                    val startRaw = a.optString("start", "")
                    val endRaw = a.optString("end", "")
                    val startMs = CalendarRules.parseDateTime(startRaw)
                    val endMs = CalendarRules.parseDateTime(endRaw)
                    val err = CalendarRules.validate(title, startMs, endMs, startRaw, endRaw)
                    if (id <= 0) ToolResult("Error: calendar_update needs the phone event id (a number) from calendar_list.", false)
                    else if (err != null) ToolResult("Error: $err", false)
                    else {
                        val gate = requestApproval(ApprovalTexts.calendarEvent("calendar_update", "Update calendar event #$id: $title", title, "$startRaw to $endRaw", a.toString()))
                        if (gate == false) ToolResult("Denied: calendar event not updated.", false)
                        else {
                            val r = calendarOps.phoneUpdate(id, title, startMs!!, endMs!!, a.optString("location", ""), a.optString("description", ""))
                            ToolResult(r, !r.startsWith("Error"))
                        }
                    }
                }
                "calendar_delete" -> {
                    val id = a.optLong("id", -1L)
                    if (id <= 0) ToolResult("Error: calendar_delete needs the phone event id (a number) from calendar_list.", false)
                    else {
                        val decision = decideApproval(ApprovalTexts.calendarEvent("calendar_delete", "Delete calendar event #$id", "Event #$id", "The event will be removed from the phone calendar.", a.toString()))
                        val gate = decision?.allowed
                        if (gate == false) ToolResult(if (decision?.rule?.isNotBlank() == true) AutoReviewRules.denyLine(decision.rule, "calendar event not deleted.") else "Denied: calendar event not deleted.", false)
                        else {
                            val r = calendarOps.phoneDelete(id)
                            ToolResult(r, !r.startsWith("Error"))
                        }
                    }
                }
                "gcal_list" -> {
                    val r = calendarOps.googleList(intArg(a, "days") ?: 7)
                    ToolResult(r, !r.startsWith("Error"))
                }
                "gcal_create" -> {
                    val title = a.optString("title", "").trim()
                    val startRaw = a.optString("start", "")
                    val endRaw = a.optString("end", "")
                    val startMs = CalendarRules.parseDateTime(startRaw)
                    val endMs = CalendarRules.parseDateTime(endRaw)
                    val err = CalendarRules.validate(title, startMs, endMs, startRaw, endRaw)
                    if (err != null) ToolResult("Error: $err", false)
                    else {
                        val gate = requestApproval(ApprovalTexts.calendarEvent("gcal_create", "Create Google Calendar event: $title", title, "$startRaw to $endRaw", a.toString()))
                        if (gate == false) ToolResult("Denied: Google Calendar event not created.", false)
                        else {
                            val r = calendarOps.googleCreate(title, startMs!!, endMs!!, a.optString("location", ""), a.optString("description", ""))
                            ToolResult(r, !r.startsWith("Error"))
                        }
                    }
                }
                "gcal_update" -> {
                    val id = a.optString("id", "").trim()
                    val title = a.optString("title", "").trim()
                    val startRaw = a.optString("start", "")
                    val endRaw = a.optString("end", "")
                    val startMs = CalendarRules.parseDateTime(startRaw)
                    val endMs = CalendarRules.parseDateTime(endRaw)
                    val err = CalendarRules.validate(title, startMs, endMs, startRaw, endRaw)
                    if (id.isEmpty()) ToolResult("Error: gcal_update needs the Google event id from gcal_list.", false)
                    else if (err != null) ToolResult("Error: $err", false)
                    else {
                        val gate = requestApproval(ApprovalTexts.calendarEvent("gcal_update", "Update Google Calendar event: $title", title, "$startRaw to $endRaw", a.toString()))
                        if (gate == false) ToolResult("Denied: Google Calendar event not updated.", false)
                        else {
                            val r = calendarOps.googleUpdate(id, title, startMs!!, endMs!!, a.optString("location", ""), a.optString("description", ""))
                            ToolResult(r, !r.startsWith("Error"))
                        }
                    }
                }
                "gcal_delete" -> {
                    val id = a.optString("id", "").trim()
                    if (id.isEmpty()) ToolResult("Error: gcal_delete needs the Google event id from gcal_list.", false)
                    else {
                        val decision = decideApproval(ApprovalTexts.calendarEvent("gcal_delete", "Delete Google Calendar event", "Event $id", "The event will be removed from Google Calendar.", a.toString()))
                        val gate = decision?.allowed
                        if (gate == false) ToolResult(if (decision?.rule?.isNotBlank() == true) AutoReviewRules.denyLine(decision.rule, "Google Calendar event not deleted.") else "Denied: Google Calendar event not deleted.", false)
                        else {
                            val r = calendarOps.googleDelete(id)
                            ToolResult(r, !r.startsWith("Error"))
                        }
                    }
                }
                "search_contacts" -> {
                    val r = contactOps.search(a.optString("query", "").trim())
                    ToolResult(r, !r.startsWith("Error"))
                }
                "send_sms" -> {
                    val to = a.optString("to", a.optString("number", "")).trim()
                    val message = a.optString("message", a.optString("text", "")).trim()
                    val bad = ContactsRules.validateMessage(to, message)
                    if (bad != null) ToolResult("Error: $bad", false)
                    else {
                        val decision = decideApproval(ApprovalTexts.sms(to, message, a.toString()))
                        val gate = decision?.allowed
                        val allowed = if (gate != null) gate else isConfirmed(asker("Send this SMS? Reply YES to send, or NO to cancel.\n\n" + ContactsRules.confirmationText("", to, message)))
                        if (!allowed) {
                            val msg = when {
                                decision?.rule?.isNotBlank() == true -> AutoReviewRules.denyLine(decision.rule, "SMS not sent.")
                                gate != null -> "Denied: SMS not sent. Corbin cancelled the approval card."
                                else -> "Not sent: Corbin did not confirm the SMS."
                            }
                            ToolResult(msg, false)
                        } else {
                            val r = contactOps.sendSms(to, message)
                            ToolResult(r, !r.startsWith("Error"))
                        }
                    }
                }
                "open_sms_draft" -> {
                    val to = a.optString("to", a.optString("number", "")).trim()
                    val message = a.optString("message", a.optString("text", "")).trim()
                    val bad = ContactsRules.validateMessage(to, message)
                    if (bad != null) ToolResult("Error: $bad", false)
                    else {
                        val gate = requestApproval(ApprovalTexts.smsDraft(to, message, a.toString()))
                        if (gate == false) ToolResult("Denied: SMS draft not opened.", false)
                        else ToolResult(contactOps.openSmsDraft(to, message), true)
                    }
                }
                "share_message" -> {
                    val text = a.optString("text", "").trim()
                    if (text.isEmpty()) ToolResult("Error: share_message needs text.", false)
                    else {
                        val gate = requestApproval(ApprovalTexts.share(text, a.toString()))
                        if (gate == false) ToolResult("Denied: text not shared.", false)
                        else ToolResult(contactOps.shareText(text), true)
                    }
                }
                "create_task" -> {
                    val title = a.optString("title", "").trim()
                    val kind = a.optString("kind", AutomationKind.PAGE).trim().lowercase().ifEmpty { AutomationKind.PAGE }
                    val source = a.optString("source", a.optString("url", "")).trim()
                    val instruction = a.optString("instruction", a.optString("what", "")).trim()
                    val everyRaw = a.opt("every_minutes") ?: a.opt("minutes")
                    val every = when (everyRaw) {
                        is Number -> everyRaw.toLong()
                        is String -> everyRaw.trim().toLongOrNull() ?: 0L
                        else -> 0L
                    }
                    val invalid = AutomationRules.validate(title, kind, source, instruction, every)
                    if (invalid != null) ToolResult("Error: $invalid", false)
                    else if (memory.isIncognito()) ToolResult("Not created: Abliterated mode never creates tasks and never writes one.", false)
                    else {
                        val r = automationOps.create(title, kind, source, instruction, every)
                        ToolResult(r, r.startsWith("Created"))
                    }
                }
                "list_tasks" -> {
                    val r = automationOps.list()
                    ToolResult(r, !r.startsWith("Error"))
                }
                "pause_task", "resume_task", "run_task_now", "delete_task", "task_history" -> {
                    val id = a.optLong("id", (a.optString("id", "").toLongOrNull() ?: -1L))
                    if (id <= 0) ToolResult("Error: ${call.name} needs a task id (a number) from list_tasks.", false)
                    else {
                        if (call.name == "delete_task") {
                            val decision = decideApproval(ApprovalTexts.deleteTask("task #$id", a.toString()))
                            if (decision?.allowed == false) return ToolResult(
                                if (decision.rule.isNotBlank()) AutoReviewRules.denyLine(decision.rule, "task #$id was not deleted.")
                                else "Denied: task #$id was not deleted.", false
                            )
                        }
                        val r = when (call.name) {
                            "pause_task" -> automationOps.pause(id)
                            "resume_task" -> automationOps.resume(id)
                            "run_task_now" -> automationOps.runNow(id)
                            "delete_task" -> automationOps.delete(id)
                            else -> automationOps.history(id)
                        }
                        ToolResult(r, !r.startsWith("Error"))
                    }
                }
                "github_list_repos" -> withGitHub { c -> c.listRepos(intArg(a, "limit") ?: 20) }
                "github_read_file" -> withGitHub { c ->
                    c.readFile(a.optString("owner", "").trim(), a.optString("repo", "").trim(), a.optString("path", "").trim(), a.optString("ref", "").trim())
                }
                "github_list_issues" -> withGitHub { c ->
                    c.listIssues(a.optString("owner", "").trim(), a.optString("repo", "").trim(), a.optString("state", "open").trim(), intArg(a, "limit") ?: 10)
                }
                "github_read_issue" -> withGitHub { c ->
                    c.readIssue(a.optString("owner", "").trim(), a.optString("repo", "").trim(), intArg(a, "number") ?: 0)
                }
                "github_read_pull" -> withGitHub { c ->
                    c.readPull(a.optString("owner", "").trim(), a.optString("repo", "").trim(), intArg(a, "number") ?: 0)
                }
                "github_create_issue" -> {
                    val owner = a.optString("owner", "").trim()
                    val repo = a.optString("repo", "").trim()
                    val title = a.optString("title", "").trim()
                    val body = a.optString("body", a.optString("text", "")).trim()
                    if (owner.isEmpty() || repo.isEmpty() || title.isEmpty()) ToolResult("Error: github_create_issue needs owner, repo and title.", false)
                    else {
                        val req = ApprovalTexts.github("github_create_issue", "Create issue in $owner/$repo: $title", "$owner/$repo", "Title: $title\n$body", a.toString())
                        val gate = requestApproval(req)
                        if (gate == null) ToolResult("Error: the approval card is not ready. Go back to the chat and try again.", false)
                        else if (!gate) ToolResult("Denied: issue not created.", false)
                        else withGitHub { c -> c.createIssue(owner, repo, title, body) }
                    }
                }
                "github_comment" -> {
                    val owner = a.optString("owner", "").trim()
                    val repo = a.optString("repo", "").trim()
                    val number = intArg(a, "number") ?: 0
                    val body = a.optString("body", a.optString("text", "")).trim()
                    if (owner.isEmpty() || repo.isEmpty() || number <= 0 || body.isEmpty()) ToolResult("Error: github_comment needs owner, repo, number and body.", false)
                    else {
                        val req = ApprovalTexts.github("github_comment", "Comment on #$number in $owner/$repo", "$owner/$repo", body, a.toString())
                        val gate = requestApproval(req)
                        if (gate == null) ToolResult("Error: the approval card is not ready. Go back to the chat and try again.", false)
                        else if (!gate) ToolResult("Denied: comment not posted.", false)
                        else withGitHub { c -> c.comment(owner, repo, number, body) }
                    }
                }
                "github_close_issue" -> {
                    val owner = a.optString("owner", "").trim()
                    val repo = a.optString("repo", "").trim()
                    val number = intArg(a, "number") ?: 0
                    if (owner.isEmpty() || repo.isEmpty() || number <= 0) ToolResult("Error: github_close_issue needs owner, repo and number.", false)
                    else {
                        val req = ApprovalTexts.github("github_close_issue", "Close issue #$number in $owner/$repo", "$owner/$repo", "The issue state changes to closed.", a.toString())
                        val gate = requestApproval(req)
                        if (gate == null) ToolResult("Error: the approval card is not ready. Go back to the chat and try again.", false)
                        else if (!gate) ToolResult("Denied: issue not closed.", false)
                        else withGitHub { c -> c.closeIssue(owner, repo, number) }
                    }
                }
                "mcp_list_tools" -> {
                    val cfg = McpStore.config()
                    if (cfg.url.isBlank()) ToolResult("No MCP server is set. Open Tools > Connectors and add one.", false)
                    else {
                        val r = withContext(kotlinx.coroutines.Dispatchers.IO) { McpClient(cfg.url, McpRules.parseHeaders(cfg.headers)).listTools() }
                        ToolResult(r.text, r.ok)
                    }
                }
                "mcp_call" -> {
                    val toolName = a.optString("name", a.optString("tool", "")).trim()
                    val cfg = McpStore.config()
                    if (toolName.isEmpty()) ToolResult("Error: mcp_call needs name and arguments.", false)
                    else if (cfg.url.isBlank()) ToolResult("No MCP server is set. Open Tools > Connectors and add one.", false)
                    else {
                        val arguments = a.optJSONObject("arguments") ?: try { org.json.JSONObject(a.optString("arguments", "{}")) } catch (e: Exception) { org.json.JSONObject() }
                        var mcpDecision: ApprovalDecision? = null
                        val callOk = if (McpRules.isWrite(toolName)) {
                            val req = ApprovalTexts.mcp(toolName, "Arguments: " + arguments.toString().take(400), a.toString())
                            mcpDecision = decideApproval(req)
                            mcpDecision?.allowed == true
                        } else true
                        if (!callOk) {
                            val mcpRule = mcpDecision?.rule.orEmpty()
                            ToolResult(
                                if (mcpRule.isNotBlank()) AutoReviewRules.denyLine(mcpRule, "MCP tool $toolName was not called.")
                                else "Denied: MCP tool $toolName was not called.", false
                            )
                        }
                        else {
                            val r = withContext(kotlinx.coroutines.Dispatchers.IO) { McpClient(cfg.url, McpRules.parseHeaders(cfg.headers)).callTool(toolName, arguments) }
                            ToolResult(r.text, r.ok)
                        }
                    }
                }
                "cloud_run" -> {
                    val task = a.optString("task", a.optString("what", "")).trim()
                    if (task.isEmpty()) ToolResult("Error: cloud_run needs task text.", false)
                    else if (memory.isIncognito()) ToolResult(CloudRules.ABLITERATED_LINE, false)
                    else {
                        val req = ApprovalRequest(
                            tool = "cloud_run",
                            action = "Run a task on the cloud computer",
                            target = "GitHub Actions · ${CloudRules.REPO_NAME} (private)",
                            detail = task,
                            argsJson = a.toString()
                        )
                        val decision = decideApproval(req)
                        if (decision == null) ToolResult("Error: the approval card is not ready. Go back to the chat and try again.", false)
                        else if (!decision.allowed) ToolResult(if (decision.rule.isNotBlank()) AutoReviewRules.denyLine(decision.rule, "the cloud task was not sent.") else "Denied: the cloud task was not sent.", false)
                        else {
                            val ops = cloudOps ?: RealCloudOps(files, { memory.isIncognito() }, { f -> onFileMade?.invoke(f) })
                            val outcome = withContext(Dispatchers.IO) {
                                ops.run(task) { label -> CloudBridge.progress?.invoke(label) }
                            }
                            when (outcome) {
                                is CloudOutcome.Done -> {
                                    val head = "Cloud task done. Result file: ${outcome.savedFile?.name ?: "saved"} (${outcome.savedFile?.length() ?: 0} bytes).\n"
                                    ToolResult(head + outcome.text.take(4000), true)
                                }
                                is CloudOutcome.Failed -> {
                                    val tail = if (outcome.logTail.isNotBlank()) "\nLast lines of the log:\n" + outcome.logTail.take(2000) else ""
                                    val plain = "Cloud task failed: " + outcome.message + tail
                                    CloudBridge.notice?.invoke(plain)
                                    ToolResult(plain, false)
                                }
                            }
                        }
                    }
                }
                "booking_fill" -> {
                    if (incognito()) return blockedResult(BookingRules.ABL_OFF_BODY)
                    val details = memory.myDetails()
                    val (okDetails, valid) = BookingRules.validDetails(details)
                    if (!okDetails) {
                        logWeb("booking_fill", false, BookingRules.BOOKING_NO_DETAILS)
                        return ToolResult(BookingRules.BOOKING_NO_DETAILS, false)
                    }
                    val filled = try { web.fillBookingDetails(valid) } catch (e: CancellationException) { throw e } catch (e: Exception) { FillResult(false) }
                    if (!filled.ok || filled.filled.isEmpty()) {
                        logWeb("booking_fill", false, BookingRules.BOOKING_NO_FIELDS)
                        return ToolResult(BookingRules.BOOKING_NO_FIELDS, false)
                    }
                    val values = ArrayList<String>()
                    for (f in filled.filled) {
                        val label = BookingRules.clean(f.label.ifBlank { "Field" }, 60)
                        val value = f.value
                        if (value.isEmpty()) continue
                        webTyped.removeAll { it.label.equals(label, ignoreCase = true) }
                        webTyped.add(WebActions.TypedValue(label, value))
                        values.add("$label: $value")
                    }
                    logWeb("booking_fill", true, BookingRules.BOOKING_FILLED_LINE)
                    ToolResult("Filled the booking form from My details.\n${values.joinToString("\n") { "- $it" }}\nThe final book or confirm button still needs your approval.", true)
                }
                "payment_use" -> {
                    if (incognito()) return blockedResult(BookingRules.PAYMENT_OFF)
                    val snap = webSnapshot()
                    if (snap == null || !BookingRules.isPaymentLike(snap)) {
                        logWeb("payment_use", false, BookingRules.PAYMENT_NOT_PAYMENT_PAGE)
                        return ToolResult(BookingRules.PAYMENT_NOT_PAYMENT_PAGE, false)
                    }
                    val card = try { paymentOps.publicCard() } catch (e: Exception) { null }
                    if (card == null) {
                        val detail = BookingRules.paymentHandoffDetail(snap)
                        val req = ApprovalRequest(tool = "payment_handoff", action = BookingRules.PAYMENT_NO_CARD, target = "Payment", detail = detail, argsJson = a.toString())
                        val allowed = try { requestApproval(req) } catch (e: CancellationException) { throw e } catch (e: Exception) { null }
                        if (allowed == true) {
                            logWeb("payment_handoff", true, BookingRules.PAYMENT_NO_CARD)
                            ToolResult(BookingRules.PAYMENT_HANDOFF, true)
                        } else {
                            val line = if (allowed == false) BookingRules.PAYMENT_NO_CARD else "Error: approval is not available right now, so I didn't fill a card."
                            logWeb("payment_handoff", false, line)
                            ToolResult(line, false)
                        }
                    } else {
                        val copy = BookingRules.paymentApproval(snap, "", webTyped.toList())
                        val s = copy.summary ?: BookingRules.summaryForPage(snap)
                        val req = ApprovalRequest(tool = "payment_use", action = BookingRules.PAYMENT_APPROVE, target = copy.title, detail = copy.detail, argsJson = a.toString())
                        val allowed = try { requestApproval(req) } catch (e: CancellationException) { throw e } catch (e: Exception) { null }
                        if (allowed != true) {
                            val line = if (allowed == false) BookingRules.PAYMENT_DENIED_LINE else "Error: approval is not available right now, so I didn't fill the card."
                            logWeb("payment_use", false, line)
                            ToolResult(line, false)
                        } else {
                            logWeb("approval", true, "approved payment to ${s.merchant}")
                            val use = try { paymentOps.use() } catch (e: Exception) { PaymentUseResult(false, error = BookingRules.PAYMENT_FILL_FAILED) }
                            if (!use.ok) {
                                val line = use.error.ifBlank { BookingRules.PAYMENT_FILL_FAILED }
                                logWeb("payment_use", false, line)
                                ToolResult(line, false)
                            } else {
                                try { memory.addPayment(PaymentRow(merchant = s.merchant, item = s.item, amount = s.amount, total = s.total, last4 = use.last4.ifBlank { card.last4 }, pageUrl = snap.url)) } catch (e: Exception) { }
                                logWeb("payment_use", true, BookingRules.PAYMENT_FILLED_LINE)
                                ToolResult("Filled payment details (hidden) for ${s.merchant}. The final pay button still needs your approval.", true)
                            }
                        }
                    }
                }
                "vault_use" -> {
                    if (incognito()) return blockedResult(VaultRules.ABL_OFF_BODY)
                    val query = a.optString("query", a.optString("site", a.optString("name", a.optString("entry", "")))).trim()
                    val snap = webSnapshot()
                    val pageUrl = snap?.url.orEmpty()
                    val botId = bot?.id ?: BotRules.ROOK_ID
                    val use = vaultOps.find(query, pageUrl, botId)
                    if (use.message != null) return ToolResult(use.message, false)
                    val entry = use.entry
                    if (entry == null) {
                        if (snap != null && WebActions.signInNeeded(snap)) {
                            val (waited, err) = ensureWebSignIn()
                            if (!waited && err != null) return ToolResult(err, false)
                        }
                        val site = query.ifBlank { VaultRules.siteFromUrl(pageUrl).ifBlank { "this page" } }
                        logWeb("vault_use", false, "no saved entry for $site", "", site)
                        return ToolResult(VaultRules.noEntryLine(site), false)
                    }
                    if (bot != null && !BotPermissions.vaultAllowed(bot, entry.id)) return blockedResult(BotPermissions.blockedVaultLine(bot, entry.site))
                    val target = if (entry.username.isBlank()) "Use saved login for ${entry.site}" else "Use saved login for ${entry.site} as ${entry.username}"
                    val req = ApprovalRequest(tool = "vault_use", action = VaultRules.APPROVAL_LABEL, target = target, detail = VaultRules.approvalDetail(entry), argsJson = a.toString())
                    val allowed = try { requestApproval(req) } catch (e: CancellationException) { throw e } catch (e: Exception) { null }
                    if (allowed != true) {
                        val line = if (allowed == false) "You said no, so I didn't use the saved login for ${entry.site}." else "Error: approval is not available right now, so I didn't use the saved login for ${entry.site}."
                        logWeb("vault_use", false, line, "", entry.site)
                        return ToolResult(line, false)
                    }
                    logWeb("approval", true, "approved — ${VaultRules.APPROVAL_LABEL}", "", entry.site)
                    val secret = vaultOps.secret(entry.id)
                    if (secret.isNullOrEmpty()) {
                        val line = VaultRules.DECRYPT_FAILED
                        logWeb("vault_use", false, line, "", entry.site)
                        return ToolResult(line, false)
                    }
                    val filled = try { web.vaultFillAndSignIn(entry.username, secret) } catch (e: CancellationException) { throw e } catch (e: Exception) { false }
                    if (!filled) {
                        val line = "Could not fill the saved login on this page."
                        logWeb("vault_use", false, line, "", entry.site)
                        return ToolResult(line, false)
                    }
                    try { vaultOps.markUsed(entry.id, System.currentTimeMillis()) } catch (e: Exception) { }
                    val step = VaultRules.lockedLine(entry.site, entry.username)
                    logWeb("vault_use", true, step, "", entry.site)
                    ToolResult(VaultRules.signedInLine(entry.site, entry.username), true)
                }
                "vault_get" -> {
                    val query = a.optString("query", a.optString("site", a.optString("name", ""))).trim()
                    val lookup = vaultOps.search(query)
                    if (lookup.message != null) ToolResult(lookup.message, lookup.ok)
                    else if (lookup.entries.isEmpty()) ToolResult("No saved login matched \"$query\".", true)
                    else {
                        val denied = if (bot != null) lookup.entries.firstOrNull { !BotPermissions.vaultAllowed(bot, it.id) } else null
                        if (denied != null && bot != null) blockedResult(BotPermissions.blockedVaultLine(bot, denied.site))
                        else ToolResult(BotPermissions.vaultText(lookup.entries.map { VaultLogin(it.id, it.site, it.url, it.username, it.note) }), true)
                    }
                }
                "request_payment" -> {
                    val what = a.optString("what", a.optString("item", "")).trim()
                    val amount = a.optString("amount", "").trim()
                    val url = a.optString("url", "").trim()
                    if (what.isEmpty() || amount.isEmpty() || !(url.startsWith("http://") || url.startsWith("https://"))) {
                        ToolResult("Error: request_payment needs what, amount and an http(s) url.", false)
                    } else {
                        val req = ApprovalTexts.payment(what, amount, url, a.toString())
                        val decision = decideApproval(req)
                        if (decision == null) ToolResult("Error: the approval card is not ready. Go back to the chat and try again.", false)
                        else if (!decision.allowed) ToolResult(if (decision.rule.isNotBlank()) AutoReviewRules.denyLine(decision.rule, "payment cancelled. Nothing was opened and no money moved.") else "Denied: payment cancelled. Nothing was opened and no money moved.", false)
                        else {
                            var launched = false
                            try { BrowserBridge.launch?.invoke(url); launched = true } catch (e: Exception) { launched = false }
                            if (!launched) ToolResult("Rook cannot pay itself, and no browser was available to open $url. Open the payment page yourself.", false)
                            else ToolResult("Rook cannot pay itself. Opened the payment page in the browser so Corbin can pay. Rook did not pay and stores no card number.", true)
                        }
                    }
                }
                else -> ToolResult(
                    "Error: unknown tool '${call.name}'. Available tools: open_url, read_page, click, type_into, upload_file, scroll, wait_for, go_back, describe_screen, spawn_agent, send_message, read_inbox, delegate_to_bot, join_delegations, peer_bot, remember, recall, make_file, make_image, make_video, write_file, list_files, share_file, attach_files, notify, ask, set_clock_alarm, set_alarm, list_alarms, cancel_alarm, set_timer, list_timers, cancel_timer, schedule_job, read_screen, tap_text, tap_xy, swipe, back, home, recents, open_app, read_sheet, summarize_sheet, read_image, extract_text, gmail_search, gmail_read, gmail_send, gmail_draft, calendar_list, calendar_create, calendar_update, calendar_delete, gcal_list, gcal_create, gcal_update, gcal_delete, drive_list, drive_search, drive_read, drive_download, drive_upload, drive_create_folder, drive_share_link, search_contacts, send_sms, open_sms_draft, share_message, create_task, list_tasks, pause_task, resume_task, run_task_now, delete_task, task_history, use_skill, save_skill, list_skills, github_list_repos, github_read_file, github_list_issues, github_read_issue, github_read_pull, github_create_issue, github_comment, github_close_issue, mcp_list_tools, mcp_call, request_payment, cloud_run, web_search, stripe_payment_link, stripe_list_payments, stripe_get_payment, stripe_refund, mail_inbox, mail_read, mail_draft, mail_send, lrw_workspace_read, lrw_save_lead, lrw_make_demo, lrw_open_demo, lrw_save_draft, lrw_note, vault_get, ask_secret, which_machine.",
                    false
                )
            }
        } catch (e: CancellationException) {
            throw e
        } catch (e: Exception) {
            ToolResult("Error: ${e.message ?: "tool failed"}", false)
        } finally {
            preApproved.remove(call.name)
        }
    }

    /** Runs a read-only GitHub call when a token is saved; otherwise returns one plain line. */
    private suspend fun pickConnectorAccount(connector: String): Pair<ConnectorAccount?, ToolResult?> {
        if (incognito()) return null to blockedResult(ConnectorAccounts.ABL_PICKER)
        val st = try { accountsProvider?.invoke() ?: JobApp.context?.let { ConnectorAccountsService.state(it) } ?: emptyMap() } catch (e: Exception) { emptyMap() }
        if (st.isEmpty()) return null to null
        val list = ConnectorAccounts.accountsFor(st, connector)
        if (list.isEmpty()) return null to ToolResult("${ConnectorAccounts.connectorLabel(connector)} is not connected. Open Options > Connectors and add an account.", false)
        val key = chatKey.ifBlank { chatLabel }
        var pick = ConnectorAccounts.pickAccount(st, connector, userRequest, key, false)
        if (pick.status == "ask") {
            val answer = try { asker(pick.question) } catch (e: CancellationException) { throw e } catch (e: Exception) { null }
            if (answer.isNullOrBlank()) return null to ToolResult(pick.question, false)
            pick = ConnectorAccounts.answerAccount(st, connector, answer, key, false)
            if (pick.status == "ask") return null to ToolResult(pick.question, false)
        }
        if (pick.status == "off") return null to blockedResult(pick.line)
        if (pick.status != "picked" || pick.account == null) return null to ToolResult(pick.line, false)
        val account = pick.account
        if (!account.signedIn) return null to ToolResult("${ConnectorAccounts.connectorLabel(connector)} account ${ConnectorAccounts.display(account)} is not signed in on this phone. Open Options > Connectors and tap Sign in.", false)
        return account to null
    }

    private fun withSource(connector: String, account: ConnectorAccount?, text: String): String {
        val line = ConnectorAccounts.sourceLine(connector, account)
        if (line.isEmpty() || text.startsWith("Error")) return text
        return line + "\n" + text
    }

    private suspend fun withGitHub(block: suspend (GitHubClient) -> String): ToolResult {
        val (account, err) = pickConnectorAccount("github")
        if (err != null) return err
        val handle = account?.address?.removePrefix("@").orEmpty()
        val ctx = JobApp.context
        val token = if (handle.isNotBlank() && ctx != null) GitHubAccountVault.token(ctx, handle) else GitHubSession.token()
        if (token.isNullOrBlank()) {
            return if (account != null) ToolResult("GitHub account ${ConnectorAccounts.display(account)} is not signed in on this phone. Open Options > Connectors and tap Sign in.", false)
            else ToolResult("GitHub is not connected. Open Tools > Connectors and tap Connect GitHub.", false)
        }
        val r = withContext(kotlinx.coroutines.Dispatchers.IO) { block(GitHubClient(token, base = GitHubSession.apiBase)) }
        val bad = r.startsWith("Error") || r.startsWith("GitHub is unreachable") || r.startsWith("GitHub error") || r.startsWith("GitHub is not connected")
        return ToolResult(withSource("github", account, r), !bad)
    }

    /** True when Corbin's answer to a confirmation card is a clear yes. */
    private fun isConfirmed(answer: String?): Boolean {
        val a = answer?.trim()?.lowercase().orEmpty()
        if (a.isEmpty()) return false
        val first = a.split(Regex("[\\s.,!]+")).firstOrNull().orEmpty()
        return first in setOf("yes", "y", "ok", "okay", "send", "confirm", "confirmed", "sure")
    }

    private fun helperFallback(text: String): ToolResult =
        ToolResult("$text The main bot does this part itself instead. Do not call that helper again; use your own tools now and say what you changed.", false)

    private fun webResult(text: String): ToolResult {
        val bad = text.startsWith("Error") || text.startsWith("The browser is not") || text.startsWith("Timed out")
        return ToolResult(text, !bad)
    }

    private fun phoneResult(text: String): ToolResult {
        val bad = text.startsWith("Error") || text.startsWith("Nothing changed") || text.startsWith("Screen control is off")
        return ToolResult(text, !bad)
    }

    private fun intArg(a: org.json.JSONObject, key: String): Int? {
        return when (val v = a.opt(key)) {
            is Number -> v.toInt()
            is String -> v.trim().toIntOrNull()
            else -> null
        }
    }

    private suspend fun openUrl(raw: String): ToolResult {
        val url = raw.trim()
        if (url.isEmpty()) return ToolResult("Error: open_url needs a url argument.", false)
        val full = if (url.startsWith("http://") || url.startsWith("https://")) url else "https://$url"
        val pre = WebPageInfo(url = full, title = "")
        webApprovalOrDeny("open_url", full, WebActions.ActionDetail(page = pre), "open the payment page", JSONObject().put("url", full))?.let { return it }
        val info = web.open(full)
        if (info.error != null) {
            logWeb("open_url", false, BrowserRules.loadFailed(full, info.error), "", WebActions.pageNameFromUrl(full))
            return ToolResult(BrowserRules.loadFailed(full, info.error), false)
        }
        val after = webSnapshot()
        if (after?.hasCaptcha == true) return ToolResult(WebActions.CAPTCHA_LINE, false)
        val sign = ensureWebSignIn()
        if (sign.second != null && sign.second != WebActions.CAPTCHA_LINE) return ToolResult(sign.second!!, false)
        if (sign.first) {
            val read = try { web.readPage() } catch (e: CancellationException) { throw e } catch (e: Exception) { "" }
            logWeb("open_url", true, "Corbin signed in, page ready", "", WebActions.pageNameFromUrl(full))
            return ToolResult("You signed in. I'll carry on from here.\n$read", true)
        }
        var title = info.title
        var pageUrl = info.url
        var text = Consent.cleanText(info.text)
        val rawWall = Consent.looksLikeConsentWall(info.text)
        var wall = Consent.looksLikeConsentWall(text) || rawWall
        var viaPrint = false
        if (wall || text.length < 80) {
            // The page may still be a consent wall or have little text: try the same URL's print view once.
            val retry = try { web.open(Consent.withPrintParam(full)) } catch (e: Exception) { null }
            val rt = if (retry != null && retry.error == null) Consent.cleanText(retry.text) else ""
            if (retry != null && retry.error == null && !Consent.looksLikeConsentWall(rt) && rt.length >= 40) {
                title = retry.title
                text = rt
                wall = false
                viaPrint = true
            }
        }
        if (wall) {
            return if (Consent.looksLikeConsentWall(text) || rawWall) {
                ToolResult("Error: could not read $full, consent wall. I skipped it and did not use it as a source. Try another search result.", false)
            } else {
                ToolResult("Error: could not read $full, the page had almost no readable text. I skipped it and did not use it as a source.", false)
            }
        }
        val noteLine = if (viaPrint) "Note: the live page wanted a cookie accept, so I read the print view instead.\n" else ""
        val loaded = "${noteLine}URL: ${pageUrl.ifBlank { full }}\nTitle: $title\nVisible text:\n${text.take(1200)}"
        logWeb("open_url", true, loaded, "", WebActions.pageNameFromUrl(pageUrl.ifBlank { full }))
        return ToolResult(loaded, true)
    }


    private suspend fun runWebAction(name: String, a: JSONObject): ToolResult {
        val page = webSnapshot()
        if (page != null && WebActions.isCaptchaPage(page) && name != "screenshot") {
            logWeb(name, false, WebActions.CAPTCHA_LINE, "", WebActions.pageNameFromUrl(page.url))
            return ToolResult(WebActions.CAPTCHA_LINE, false)
        }
        return when (name) {
            "read_page", "describe_screen" -> {
                val sign = ensureWebSignIn()
                if (sign.second == WebActions.CAPTCHA_LINE) return ToolResult(WebActions.CAPTCHA_LINE, false)
                val raw = if (name == "describe_screen") web.describe() else web.readPage()
                val low = raw.lowercase()
                if (!raw.startsWith("Error") && (Consent.looksLikeConsentWall(raw) || low.contains("we value your privacy"))) {
                    failing(name, a, name, "could not read the page, consent wall. I skipped it and did not use it as a source.")
                } else {
                    val ok = !raw.startsWith("Error")
                    logWeb(name, ok, raw, "", page?.let { WebActions.pageNameFromUrl(it.url) } ?: "")
                    val prefix = if (sign.first) WebActions.SIGN_IN_DONE + "\n" else ""
                    val text = raw
                    ToolResult(prefix + text, ok)
                }
            }
            "click" -> {
                val sign = ensureWebSignIn()
                if (sign.second == WebActions.CAPTCHA_LINE) return ToolResult(WebActions.CAPTCHA_LINE, false)
                val target = a.optString("target", a.optString("text", a.optString("selector", ""))).trim()
                if (target.isEmpty()) return failing(name, a, name, "click needs a target, like the visible label on the button.")
                val pick = web.inspect("click", target)
                val what = "the ${WebActions.friendly(target, "button").lowercase(Locale.US)} button"
                if (pick == null) return failing(name, a, name, "the page did not answer in time.", target)
                if (!pick.found) return failing(name, a, name, WebActions.notFound(what) + ". Read the page again and use a real label from it.", target)
                if (pick.many) return failing(name, a, name, WebActions.manyMatch(what) + ". Read the page again and use a more exact label.", target)
                val c = pick.candidate!!
                val detail = WebActions.ActionDetail(elementType = c.elementType, inForm = c.inForm, href = c.href, page = page)
                val actual = c.label.ifBlank { c.aria }.ifBlank { c.placeholder }.ifBlank { c.name }.ifBlank { c.id }.ifBlank { target }
                val stop = WebActions.stopReason("click", actual, detail)
                var bookingApproval: BookingRules.ApprovalText? = null
                if (stop.isNotEmpty()) {
                    if (BookingRules.isBookingAction("click", actual, page, webTyped.toList(), stop)) {
                        val b = BookingRules.bookingApproval(page, actual, webTyped.toList())
                        bookingApproval = b
                        val req = ApprovalRequest(tool = "booking_confirm", action = b.what, target = b.title, detail = b.detail, argsJson = a.toString())
                        val allowed = try { requestApproval(req) } catch (e: CancellationException) { throw e } catch (e: Exception) { null }
                        if (allowed != true) {
                            val line = if (allowed == false) BookingRules.BOOKING_DENIED_LINE else "Error: approval is not available right now, so I didn't book that."
                            logWeb("click", false, line, actual, b.title)
                            return ToolResult(line, false)
                        }
                        logWeb("approval", true, "approved: ${b.what}", actual, b.title)
                    } else {
                        val denial = webApprovalOrDeny("click", actual, detail, "click \"${WebActions.clean(actual, 50)}\"", a)
                        if (denial != null) return denial
                    }
                }
                val r = web.exactClick(actual)
                val ok = !r.startsWith("Error")
                if (ok) {
                    try {
                        if (bookingApproval != null) {
                            memory.addBooking(BookingRow(place = bookingApproval.place, dateTime = bookingApproval.dateTime, what = bookingApproval.what, pageUrl = page?.url.orEmpty(), price = BookingRules.priceLines(page).joinToString("; ")))
                        } else if (Regex("\\bcancel\\b", RegexOption.IGNORE_CASE).containsMatchIn(actual)) {
                            val hit = memory.bookings().firstOrNull { it.status == BookingRules.STATUS_BOOKED && it.pageUrl.isNotBlank() && it.pageUrl == page?.url }
                            if (hit != null) memory.updateBookingStatus(hit.id, BookingRules.STATUS_CANCELLED)
                        }
                    } catch (e: Exception) { }
                }
                logWeb("click", ok, r, actual, page?.let { WebActions.pageNameFromUrl(it.url) } ?: "")
                ToolResult(r, ok)
            }
            "type_into" -> {
                val sign = ensureWebSignIn()
                if (sign.second == WebActions.CAPTCHA_LINE) return ToolResult(WebActions.CAPTCHA_LINE, false)
                val field = a.optString("field", a.optString("target", a.optString("label", ""))).trim()
                val text = a.optString("text", a.optString("value", ""))
                if (field.isEmpty()) return failing(name, a, name, "type_into needs a field, like the visible label on the box.")
                val pick = web.inspect("type_into", field)
                val what = "the ${WebActions.friendly(field, "field").lowercase(Locale.US)} box"
                if (pick == null) return failing(name, a, name, "the page did not answer in time.", field)
                if (!pick.found) return failing(name, a, name, WebActions.notFound(what) + ". Read the page again and use a real label from it.", field)
                if (pick.many) return failing(name, a, name, WebActions.manyMatch(what) + ". Read the page again and use a more exact label.", field)
                val c = pick.candidate!!
                val detail = WebActions.ActionDetail(elementType = c.elementType, inForm = c.inForm, page = page)
                val actual = c.label.ifBlank { c.aria }.ifBlank { c.placeholder }.ifBlank { c.name }.ifBlank { c.id }.ifBlank { field }
                val stop = WebActions.stopReason("type_into", actual, detail)
                if (stop.isNotEmpty()) {
                    val denial = webApprovalOrDeny("type_into", actual, detail, "type into \"${WebActions.clean(actual, 50)}\"", a)
                    if (denial != null) return denial
                }
                val r = web.exactTypeInto(actual, text)
                val ok = !r.startsWith("Error")
                if (ok && text.isNotEmpty()) webTyped.add(WebActions.TypedValue(WebActions.clean(actual, 60), text))
                logWeb("type_into", ok, r, actual, page?.let { WebActions.pageNameFromUrl(it.url) } ?: "")
                ToolResult(r, ok)
            }
            "select_option" -> {
                val sign = ensureWebSignIn()
                if (sign.second == WebActions.CAPTCHA_LINE) return ToolResult(WebActions.CAPTCHA_LINE, false)
                val field = a.optString("field", a.optString("target", a.optString("label", ""))).trim()
                val option = a.optString("option", a.optString("value", a.optString("text", ""))).trim()
                if (field.isEmpty() || option.isEmpty()) return failing(name, a, name, "select_option needs a field and an option.")
                val pick = web.inspect("select_option", field)
                val what = "the ${WebActions.friendly(field, "field").lowercase(Locale.US)} box"
                if (pick == null) return failing(name, a, name, "the page did not answer in time.", field)
                if (!pick.found) return failing(name, a, name, WebActions.notFound(what) + ". Read the page again and use a real label from it.", field)
                if (pick.many) return failing(name, a, name, WebActions.manyMatch(what) + ". Read the page again and use a more exact label.", field)
                val c = pick.candidate!!
                val detail = WebActions.ActionDetail(elementType = c.elementType, inForm = c.inForm, page = page)
                val actual = c.label.ifBlank { c.aria }.ifBlank { c.name }.ifBlank { c.id }.ifBlank { field }
                val stop = WebActions.stopReason("select_option", actual, detail)
                if (stop.isNotEmpty()) {
                    val denial = webApprovalOrDeny("select_option", actual, detail, "choose \"${WebActions.clean(option, 50)}\" in \"${WebActions.clean(actual, 50)}\"", a)
                    if (denial != null) return denial
                }
                val r = web.selectOption(actual, option)
                val ok = !r.startsWith("Error")
                if (ok) webTyped.add(WebActions.TypedValue(WebActions.clean(actual, 60), option))
                logWeb("select_option", ok, r, actual, page?.let { WebActions.pageNameFromUrl(it.url) } ?: "")
                ToolResult(r, ok)
            }
            "toggle_checkbox" -> {
                val sign = ensureWebSignIn()
                if (sign.second == WebActions.CAPTCHA_LINE) return ToolResult(WebActions.CAPTCHA_LINE, false)
                val field = a.optString("field", a.optString("target", a.optString("label", ""))).trim()
                val checked = a.optBoolean("checked", a.optBoolean("tick", true))
                if (field.isEmpty()) return failing(name, a, name, "toggle_checkbox needs a field, like the visible label on the box.")
                val pick = web.inspect("toggle_checkbox", field)
                val what = "the ${WebActions.friendly(field, "field").lowercase(Locale.US)} box"
                if (pick == null) return failing(name, a, name, "the page did not answer in time.", field)
                if (!pick.found) return failing(name, a, name, WebActions.notFound(what) + ". Read the page again and use a real label from it.", field)
                if (pick.many) return failing(name, a, name, WebActions.manyMatch(what) + ". Read the page again and use a more exact label.", field)
                val c = pick.candidate!!
                val detail = WebActions.ActionDetail(elementType = c.elementType, inForm = c.inForm, page = page)
                val actual = c.label.ifBlank { c.aria }.ifBlank { c.name }.ifBlank { c.id }.ifBlank { field }
                val stop = WebActions.stopReason("toggle_checkbox", actual, detail)
                if (stop.isNotEmpty()) {
                    val denial = webApprovalOrDeny("toggle_checkbox", actual, detail, "tick \"${WebActions.clean(actual, 50)}\"", a)
                    if (denial != null) return denial
                }
                val r = web.toggleCheckbox(actual, checked)
                val ok = !r.startsWith("Error")
                logWeb("toggle_checkbox", ok, r, actual, page?.let { WebActions.pageNameFromUrl(it.url) } ?: "")
                ToolResult(r, ok)
            }
            "scroll", "wait_for", "go_back" -> {
                if (name == "wait_for" && !a.has("ms") && a.optString("text", "").isBlank()) {
                    return failing(name, a, name, "wait_for needs text to wait for or a number of milliseconds.")
                }
                val r = when (name) {
                    "scroll" -> web.scroll(a.optString("direction", "down"))
                    "wait_for" -> web.waitFor(if (a.has("ms")) a.optLong("ms", 0L).coerceIn(0L, 10_000L) else null, a.optString("text", "").takeIf { it.isNotBlank() })
                    else -> web.goBack()
                }
                val ok = !r.startsWith("Error")
                logWeb(name, ok, r, "", page?.let { WebActions.pageNameFromUrl(it.url) } ?: "")
                ToolResult(r, ok)
            }
            "screenshot" -> {
                if (!hasVision()) {
                    val line = "this bot's model can't look at pictures."
                    logWeb("screenshot", false, line, "", page?.let { WebActions.pageNameFromUrl(it.url) } ?: "")
                    return ToolResult(line, false)
                }
                val b64 = try { web.screenshotPng() } catch (e: CancellationException) { throw e } catch (e: Exception) { null }
                if (b64.isNullOrBlank()) {
                    val line = "Error: this phone's browser can't take a fresh screenshot right now, so I can't see the page."
                    logWeb("screenshot", false, line, "", page?.let { WebActions.pageNameFromUrl(it.url) } ?: "")
                    return ToolResult(line, false)
                }
                logWeb("screenshot", true, "Screenshot of the current page.", "", page?.let { WebActions.pageNameFromUrl(it.url) } ?: "")
                ToolResult("Screenshot of the current page. Look at it before the next step.", true, listOf(Attachment(name = "screenshot.png", mime = "image/png", base64 = b64, kind = AttachmentKind.IMAGE)))
            }
            else -> ToolResult("Error: unknown web action.", false)
        }
    }

    private suspend fun shareFile(raw: String): ToolResult {
        val clean = files.sanitize(raw)
        if (clean == null) return ToolResult("Error: share_file needs a file name, for example notes.txt.", false)
        val file = files.find(clean) ?: return ToolResult("Error: no file named $clean. Use list_files to see what exists.", false)
        val r = sharer(file)
        return ToolResult(r, !r.startsWith("Could not") && !r.startsWith("Sharing is not"))
    }

    private suspend fun attachFiles(): ToolResult {
        val picked = picker()
        if (picked == null) return ToolResult("Corbin did not pick a file.", false)
        val body = when {
            picked.text != null -> "Attached ${picked.name} (${picked.mime}). Text:\n${picked.text.take(8000)}"
            picked.base64 != null -> "Attached image ${picked.name} (${picked.mime}). The image is included with this message."
            else -> "Attached ${picked.name}."
        }
        return ToolResult(body, true, listOf(picked))
    }

    companion object {
        val BACKGROUND_BLOCKED = setOf(
            "read_screen", "tap_text", "tap_xy", "swipe", "back", "home", "recents", "open_app",
            "schedule_job", "set_clock_alarm", "set_alarm", "list_alarms", "cancel_alarm", "set_timer", "add_timer", "cancel_timer", "delete_timer", "ask", "attach_files", "share_file", "notify", "make_file", "make_image", "make_video",
            "spawn_agent", "send_message", "read_inbox", "delegate_to_bot", "join_delegations",
            "gmail_send", "gmail_draft", "send_sms", "open_sms_draft", "share_message",
            "calendar_create", "calendar_update", "calendar_delete",
            "gcal_create", "gcal_update", "gcal_delete",
            "create_task", "pause_task", "resume_task", "run_task_now", "delete_task", "save_skill",
            "github_create_issue", "github_comment", "github_close_issue", "mcp_call", "request_payment", "cloud_run",
            "slack_send", "slack_reply", "slack_dm", "teams_send", "x_post", "x_reply"
        )
    }
}
