package com.corbin.pocketagent

import android.Manifest
import android.app.Activity
import android.content.ClipData
import android.content.ClipboardManager
import android.content.ComponentName
import android.content.Context
import android.content.Intent
import android.content.pm.PackageManager
import android.graphics.Bitmap
import android.graphics.BitmapFactory
import android.graphics.Canvas
import android.graphics.Color
import android.graphics.Matrix
import android.graphics.Typeface
import android.graphics.drawable.ColorDrawable
import android.graphics.drawable.RippleDrawable
import android.content.res.ColorStateList
import android.graphics.pdf.PdfRenderer
import android.net.Uri
import android.os.Build
import android.os.Bundle
import android.os.Handler
import android.os.Looper
import android.os.ParcelFileDescriptor
import android.provider.OpenableColumns
import android.provider.Settings
import android.speech.RecognitionListener
import android.speech.RecognizerIntent
import android.speech.SpeechRecognizer
import android.util.Log
import android.util.Base64
import android.view.Gravity
import android.view.MotionEvent
import android.view.View
import android.view.ViewGroup
import android.view.inputmethod.EditorInfo
import android.widget.Button
import android.widget.EditText
import org.json.JSONObject
import android.widget.FrameLayout
import android.widget.ImageButton
import android.widget.ImageView
import android.widget.LinearLayout
import android.widget.ScrollView
import android.widget.Space
import android.widget.TextView
import android.widget.Toast
import android.app.Dialog
import androidx.activity.result.contract.ActivityResultContracts
import androidx.core.view.ViewCompat
import androidx.core.view.WindowInsetsCompat
import androidx.appcompat.app.AlertDialog
import androidx.appcompat.app.AppCompatActivity
import androidx.core.content.ContextCompat
import androidx.core.content.FileProvider
import androidx.lifecycle.lifecycleScope
import androidx.recyclerview.widget.LinearLayoutManager
import androidx.recyclerview.widget.RecyclerView
import kotlinx.coroutines.CancellationException
import kotlinx.coroutines.CompletableDeferred
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.Job
import kotlinx.coroutines.launch
import kotlinx.coroutines.runInterruptible
import kotlinx.coroutines.suspendCancellableCoroutine
import kotlinx.coroutines.withContext
import kotlinx.coroutines.withTimeoutOrNull
import java.io.BufferedInputStream
import java.io.ByteArrayInputStream
import java.io.ByteArrayOutputStream
import java.io.File
import java.util.zip.ZipInputStream
import kotlin.coroutines.resume

class MainActivity : AppCompatActivity() {
    private lateinit var root: FrameLayout
    private lateinit var contentView: LinearLayout
    private lateinit var chatList: RecyclerView
    private lateinit var adapter: ChatAdapter
    private lateinit var input: EditText
    private lateinit var inputPrompt: TextView
    private lateinit var sendButton: Button
    private lateinit var attachButton: ImageButton
    private lateinit var attachStatus: TextView
    private lateinit var settingsButton: ImageButton
    private lateinit var approvalsButton: ImageButton
    private lateinit var approvalsBadge: TextView
    private lateinit var speakerButton: ImageButton
    private lateinit var micButton: ImageButton
    private var jumpLatestButton: Button? = null
    private lateinit var voiceStatus: TextView
    private lateinit var stopButton: Button
    private lateinit var normalButton: Button
    private lateinit var abliteratedButton: Button
    private lateinit var abliteratedResetButton: ImageButton
    private lateinit var scheduledButton: ImageButton
    private lateinit var channelButton: TextView
    private lateinit var recordButton: TextView
    private lateinit var routinesButton: TextView
    private var recording = false
    private val taughtDraft = mutableListOf<RoutineStep>()
    private var pendingRecordCall: ToolCall? = null
    private var recordingBotId: Long = BotRules.ROOK_ID
    private var recordingChannelId: Long = ChannelRules.DEFAULT_ID
    private var activeChannelId: Long = ChannelRules.DEFAULT_ID
    private lateinit var filesButton: ImageButton
    private lateinit var modeSwitch: View
    private lateinit var modePill: TextView
    private lateinit var incognitoBadge: TextView
    private lateinit var titleText: TextView
    private var modelText: TextView? = null
    private lateinit var botAvatarText: TextView
    private lateinit var paletteButton: ImageButton
    private lateinit var pausedBanner: LinearLayout
    private lateinit var pausedText: TextView
    private lateinit var pausedResume: Button
    private lateinit var noticeText: TextView
    private lateinit var divider: View
    private lateinit var openTaskBar: LinearLayout
    private lateinit var openTaskText: TextView
    private lateinit var openTaskContinue: Button
    private lateinit var inputBar: LinearLayout
    private lateinit var updateCard: LinearLayout
    private lateinit var updateTitle: TextView
    private lateinit var updateStatus: TextView
    private lateinit var updateScroll: ScrollView
    private lateinit var updateButton: Button
    private lateinit var whatsNewRelease: Button
    private lateinit var updateSkipButton: Button
    private lateinit var whatsNewCard: LinearLayout
    private lateinit var whatsNewTitle: TextView
    private lateinit var whatsNewBody: TextView
    private lateinit var whatsNewScroll: ScrollView
    private lateinit var whatsNewClose: Button
    private var pendingUpdate: Updater.Release? = null
    private var deferredUpdate: Updater.Release? = null
    private var updateBusy = false
    private var updateCheckRunning = false
    private var updateCheckFailed = false
    private var leftAtMs = 0L

    private val store = SessionStore()
    private val draftSender: DraftCardSender by lazy {
        val mockBase = BuildConfig.MOCK_BASE_URL.trim()
        DraftCardSender(
            mockSender = if (mockBase.isNotBlank()) { card -> MockDraftSender(mockBase).send(card) } else null
        )
    }
    private val draftSendingIds = java.util.Collections.synchronizedSet(HashSet<String>())
    private val client = ModelClient()
    private lateinit var db: MemoryDb
    private lateinit var memory: MemoryService
    private var activeBot: Bot = Bot(BotRules.ROOK_ID, "Rook", "", "blue", false, 0L)
    private val usedSkills = mutableListOf<String>()
    private lateinit var fileStore: FileStore
    private lateinit var lrwStore: LrwStore
    private var lrwAutoRunTried = false
    private var activeTeam: AgentTeam? = null
    private var pendingHandoffBotId: Long? = null
    private var busy = false
    private var currentStepIndex = -1
    private var internalNavigation = false
    private var pendingAttachments: List<Attachment> = emptyList()
    private var pendingPrompt: String = ""
    private var pickResult: CompletableDeferred<AttachmentPack?>? = null
    private var cameraFile: File? = null
    private var lastAttachmentSend: Triple<String, List<Attachment>, String>? = null
    private var openResultId: Long = -1L
    private var deliveringResults = false
    private var notifPermContinuation: kotlinx.coroutines.CancellableContinuation<Boolean>? = null
    private var loggedMessageCount = 0
    private var ttsSpeaker: TtsSpeaker? = null
    private var recognizer: SpeechRecognizer? = null
    private var listening = false
    private var speaking = false
    private var voiceStatusError = false
    private var activeJob: Job? = null
    private lateinit var approvalRegistry: ApprovalRegistry
    private var approvalGate: ApprovalGate? = null
    private var cloudStepIndex: Int = -1
    private var stoppedByUser = false
    private var phoneSetupAdded = false
    private var menuOverlay: View? = null
    private var paletteOverlay: View? = null
    private val mainHandler = Handler(Looper.getMainLooper())
    private lateinit var alarmEngine: AlarmEngine
    private var alarmBanner: TextView? = null
    private val alarmTick = object : Runnable {
        override fun run() {
            updateAlarmBanner()
            mainHandler.postDelayed(this, 1000)
        }
    }
    private val syncPoll = object : Runnable {
        override fun run() {
            SyncManager.pull()
            mainHandler.postDelayed(this, SyncRules.INTERVAL_MS)
        }
    }

    private val resultPoll = object : Runnable {
        override fun run() {
            deliverPendingResults()
            refreshBackgroundRuns()
            mainHandler.postDelayed(this, 2500)
        }
    }

    /** Piece 62: quick poll while a background run is alive so the chat shows plain progress. */
    private val runPoll = object : Runnable {
        override fun run() {
            if (isFinishing || isDestroyed) return
            refreshBackgroundRuns()
            mainHandler.postDelayed(this, 900)
        }
    }
    private val handoffPollBusy = java.util.concurrent.atomic.AtomicBoolean(false)
    /** Piece 82/83: real heartbeat poll, handoff poll and lost-machine check while the app is open. */
    private val machinePoll = object : Runnable {
        override fun run() {
            if (isFinishing || isDestroyed) return
            if (!store.isIncognito() && store.mode == Mode.NORMAL) {
                try { MachineRuntime.local(this@MainActivity, db) } catch (e: Exception) { }
                if (handoffPollBusy.compareAndSet(false, true)) {
                    Thread {
                        try {
                            if (BuildConfig.MOCK_BASE_URL.isNotBlank()) {
                                try { MachineRuntime.refreshProofPeers(db) } catch (e: Exception) { }
                            }
                            try { MachineRuntime.checkLostRuns(db) } catch (e: Exception) { }
                            HandoffRuntime.pollBlocking(this@MainActivity, db)
                        } catch (e: Exception) { }
                        finally { handoffPollBusy.set(false) }
                        mainHandler.post {
                            if (!isFinishing && !isDestroyed) {
                                try { HandoffRuntime.applySaved(this@MainActivity, db) } catch (e: Exception) { }
                                refreshBackgroundRuns()
                            }
                        }
                    }.start()
                }
            }
            mainHandler.postDelayed(this, 1800)
        }
    }
    private val runStepIndex = HashMap<Long, Int>()
    private var runUiBotId: Long = -1L

    /** Checks the Local Reach Workshop daily schedule while the app is open. */
    private val lrwPoll = object : Runnable {
        override fun run() {
            if (!isFinishing && !isDestroyed) {
                try { maybeAutoStartLrw() } catch (e: Exception) { }
                mainHandler.postDelayed(this, 30_000)
            }
        }
    }

    private val greeting =
        "Hi Corbin. I'm Rook. Ask a question, make a document, draw a picture, or give me a job that needs the browser."
    private val incognitoNotice =
        "Incognito session. Nothing from this chat is saved. It is wiped when you leave this mode or close the app."

    private var browser: InChatBrowser? = null
    private var browserSheet: View? = null
    private var browserSheetColumn: LinearLayout? = null
    private var browserSheetSlot: FrameLayout? = null
    private var browserSheetStatus: TextView? = null
    private var browserSheetAction: TextView? = null
    private var browserSheetTake: Button? = null
    private var browserSheetDone: Button? = null
    private var browserSheetFillBar: LinearLayout? = null
    private var browserSheetFillSite: TextView? = null
    private var browserSheetFill: Button? = null
    private var browserSlot: FrameLayout? = null
    private var browserExpanded = false
    private val vaultFillLegacy = registerForActivityResult(androidx.activity.result.contract.ActivityResultContracts.StartActivityForResult()) { res ->
        if (res.resultCode == android.app.Activity.RESULT_OK) { VaultSession.unlock(); doVaultFill() }
    }

    private data class PendingLocationSend(val inputText: String, val attachments: List<Attachment>, val defaultPrompt: String)
    private val locationPrefs by lazy { getSharedPreferences("rook_location", MODE_PRIVATE) }
    private var resolvingLocation = false
    private var pendingLocationSend: PendingLocationSend? = null

    private val locationPermLauncher = registerForActivityResult(ActivityResultContracts.RequestPermission()) { granted ->
        locationPrefs.edit().putBoolean("asked", true).apply()
        val pending = pendingLocationSend
        pendingLocationSend = null
        if (pending != null) {
            if (granted) resolveLocationAndSend(pending)
            else sendInternal(pending.inputText, pending.attachments, pending.defaultPrompt,
                locationNeeded = true, locationPlace = null, locationUnavailable = true)
        }
    }

    private val notifPermLauncher = registerForActivityResult(ActivityResultContracts.RequestPermission()) { granted ->
        val c = notifPermContinuation
        notifPermContinuation = null
        if (c != null && c.isActive) c.resume(granted)
    }

    private val micPermLauncher = registerForActivityResult(ActivityResultContracts.RequestPermission()) { granted ->
        if (granted) {
            setVoiceStatus("Microphone is on. Hold Mic and speak.", false)
        } else {
            setVoiceStatus("Microphone permission is off. Rook still works with typing.", true)
        }
    }

    private val recognitionListener = object : RecognitionListener {
        override fun onReadyForSpeech(params: Bundle?) {
            if (listening) setVoiceStatus("Listening... release to send.", false)
        }

        override fun onBeginningOfSpeech() {
            if (listening) setVoiceStatus("Listening... release to send.", false)
        }

        override fun onRmsChanged(rmsdB: Float) {}
        override fun onBufferReceived(buffer: ByteArray?) {}

        override fun onEndOfSpeech() {
            if (listening) setVoiceStatus("Finishing...", false)
        }

        override fun onError(error: Int) {
            if (!listening) return
            listening = false
            setListeningUi(false)
            val msg = when (error) {
                SpeechRecognizer.ERROR_INSUFFICIENT_PERMISSIONS -> "Microphone permission is off. Rook still works with typing."
                SpeechRecognizer.ERROR_NO_MATCH, SpeechRecognizer.ERROR_SPEECH_TIMEOUT -> "I did not catch that. Hold Mic and try again."
                SpeechRecognizer.ERROR_RECOGNIZER_BUSY -> "Speech is busy right now. Try again in a moment."
                else -> "Speech is not available right now. You can still type."
            }
            safeLog("speech error=$error")
            setVoiceStatus(msg, true)
        }

        override fun onResults(results: Bundle?) {
            val text = results?.getStringArrayList(SpeechRecognizer.RESULTS_RECOGNITION)?.firstOrNull()?.trim().orEmpty()
            if (!listening) return
            listening = false
            setListeningUi(false)
            if (text.isEmpty()) {
                setVoiceStatus("I did not catch that. Hold Mic and try again.", true)
            } else {
                safeLog("speech heard len=${text.length}")
                setVoiceStatus("Heard: \"$text\"", false)
                input.setText(text)
                send()
            }
        }

        override fun onPartialResults(partialResults: Bundle?) {
            if (!listening) return
            val part = partialResults?.getStringArrayList(SpeechRecognizer.RESULTS_RECOGNITION)?.firstOrNull()?.trim().orEmpty()
            if (part.isNotEmpty()) setVoiceStatus("Listening: \"$part\"", false)
        }

        override fun onEvent(eventType: Int, params: Bundle?) {}
    }

    private fun completePick(pack: AttachmentPack?) {
        val deferred = pickResult
        pickResult = null
        if (deferred != null && !deferred.isCompleted) deferred.complete(pack)
    }

    private fun readPickedUri(uri: Uri?, mimeHint: String? = null) {
        if (uri == null) { completePick(null); return }
        lifecycleScope.launch {
            val att = withContext(Dispatchers.IO) { readAttachmentPack(uri, mimeHint) }
            completePick(att)
        }
    }

    private val attachLauncher = registerForActivityResult(ActivityResultContracts.OpenDocument()) { uri ->
        readPickedUri(uri)
    }

    private val galleryLauncher = registerForActivityResult(ActivityResultContracts.GetContent()) { uri ->
        readPickedUri(uri, "image/*")
    }

    private val cameraLauncher = registerForActivityResult(ActivityResultContracts.TakePicture()) { ok ->
        val file = cameraFile
        cameraFile = null
        if (!ok || file == null || !file.isFile) { completePick(null); return@registerForActivityResult }
        lifecycleScope.launch {
            val name = "photo_${System.currentTimeMillis()}.jpg"
            val att = withContext(Dispatchers.IO) {
                val raw = file.readBytes()
                val saved = fileStore.saveSharedBytes(name, raw)
                val savedName = saved.file?.name ?: name
                readAttachmentBytes(raw, name, "image/jpeg", savedName)
            }
            runCatching { file.delete() }
            completePick(att)
        }
    }

    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        setContentView(R.layout.activity_main)

        root = findViewById(R.id.root)
        contentView = findViewById(R.id.contentView)
        chatList = findViewById(R.id.chatList)
        input = findViewById(R.id.input)
        inputPrompt = findViewById(R.id.inputPrompt)
        inputPrompt.visibility = View.GONE
        jumpLatestButton = findViewById(R.id.jumpLatestButton)
        sendButton = findViewById(R.id.sendButton)
        attachButton = findViewById(R.id.attachButton)
        attachStatus = findViewById(R.id.attachStatus)
        settingsButton = findViewById(R.id.settingsButton)
        paletteButton = findViewById(R.id.paletteButton)
        paletteButton.setOnClickListener { openPalette() }
        channelButton = findViewById(R.id.channelButton)
        channelButton.setOnClickListener { openChannelsDialog() }
        recordButton = findViewById(R.id.recordButton)
        routinesButton = findViewById(R.id.routinesButton)
        approvalsButton = findViewById(R.id.approvalsButton)
        approvalsBadge = findViewById(R.id.approvalsBadge)
        speakerButton = findViewById(R.id.speakerButton)
        micButton = findViewById(R.id.micButton)
        voiceStatus = findViewById(R.id.voiceStatus)
        stopButton = findViewById(R.id.stopButton)
        normalButton = findViewById(R.id.normalModeButton)
        abliteratedButton = findViewById(R.id.abliteratedModeButton)
        abliteratedResetButton = findViewById(R.id.abliteratedResetButton)
        scheduledButton = findViewById(R.id.scheduledButton)
        filesButton = findViewById(R.id.filesButton)
        modeSwitch = findViewById(R.id.modeSwitch)
        modePill = findViewById(R.id.modePill)
        incognitoBadge = findViewById(R.id.incognitoBadge)
        titleText = findViewById(R.id.titleText)
        modelText = findViewById(R.id.modelText)
        botAvatarText = findViewById(R.id.botAvatarText)
        pausedBanner = findViewById(R.id.pausedBanner)
        pausedText = findViewById(R.id.pausedText)
        pausedResume = findViewById(R.id.pausedResume)
        noticeText = findViewById(R.id.noticeText)
        divider = findViewById(R.id.divider)
        alarmBanner = TextView(this).apply {
            textSize = 13f
            setTextColor(android.graphics.Color.parseColor("#eaf4ff"))
            setPadding(dp(12), dp(8), dp(12), dp(8))
            background = android.graphics.drawable.GradientDrawable().apply {
                cornerRadius = dp(10).toFloat()
                setColor(android.graphics.Color.parseColor("#1a3354"))
                setStroke(dp(1), android.graphics.Color.parseColor("#3f6896"))
            }
            visibility = View.GONE
        }
        alarmEngine = AlarmBridge.engine(this)
        alarmEngine.activeChannelId = ChannelPrefs.current(this)
        openTaskBar = findViewById(R.id.openTaskBar)
        openTaskText = findViewById(R.id.openTaskText)
        openTaskContinue = findViewById(R.id.openTaskContinue)
        inputBar = findViewById(R.id.inputBar)
        try {
            val idx = contentView.indexOfChild(inputBar)
            if (idx >= 0 && alarmBanner != null) {
                contentView.addView(alarmBanner, idx, LinearLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.WRAP_CONTENT).apply {
                    leftMargin = dp(16); rightMargin = dp(16); bottomMargin = dp(6)
                })
            }
        } catch (e: Exception) { }
        updateCard = findViewById(R.id.updateCard)
        updateTitle = findViewById(R.id.updateTitle)
        updateStatus = findViewById(R.id.updateStatus)
        updateScroll = findViewById(R.id.updateScroll)
        updateButton = findViewById(R.id.updateButton)
        whatsNewRelease = findViewById(R.id.whatsNewRelease)
        updateSkipButton = findViewById(R.id.updateSkipButton)
        whatsNewCard = findViewById(R.id.whatsNewCard)
        whatsNewTitle = findViewById(R.id.whatsNewTitle)
        whatsNewBody = findViewById(R.id.whatsNewBody)
        whatsNewScroll = findViewById(R.id.whatsNewScroll)
        whatsNewClose = findViewById(R.id.whatsNewClose)
        updateSkipButton.stateListAnimator = null
        whatsNewClose.stateListAnimator = null

        normalButton.stateListAnimator = null
        abliteratedButton.stateListAnimator = null
        stopButton.stateListAnimator = null
        openTaskContinue.stateListAnimator = null

        if (AppLockPrefs.enabled(this) && AppLock.machine.isCovered) root.visibility = View.INVISIBLE
        val docsDir = getExternalFilesDir(android.os.Environment.DIRECTORY_DOCUMENTS) ?: File(filesDir, "documents")
        // A fresh Activity starts a fresh session: any incognito files left by a dead process go now.
        File(cacheDir, "incognito_files").deleteRecursively()
        fileStore = FileStore(docsDir, File(cacheDir, "incognito_files")) { store.isIncognito() }
        db = MemoryDb(this)
        ProofSeed.maybeSeed(this, db)
        if (!store.isIncognito()) { try { MachineRuntime.local(this, db) } catch (e: Exception) { } }
        lrwStore = LrwStore(File(filesDir, "lrw"), incognito = { store.isIncognito() }, mirror = db)
        JobApp.context = applicationContext
        activeBot = BotRules.resolveActive(db.bots(), BotPrefs.active(this))
        activeChannelId = ChannelPrefs.current(this)
        if (store.isIncognito()) activeChannelId = ChannelRules.DEFAULT_ID
        try {
            db.ensureDefaultChannel(System.currentTimeMillis())
            if (db.channel(activeChannelId) == null) { activeChannelId = ChannelRules.DEFAULT_ID; if (!store.isIncognito()) ChannelPrefs.set(this, activeChannelId) }
        } catch (e: Exception) { activeChannelId = ChannelRules.DEFAULT_ID }
        alarmEngine.activeChannelId = activeChannelId
        memory = MemoryService(db, incognito = { store.isIncognito() }, botId = activeBot.id, channelId = activeChannelId)
        if (!store.isIncognito() && store.mode == Mode.NORMAL) {
            try { memory.activeSessionId = db.ensureSessionInChannel(activeBot.id, activeChannelId, System.currentTimeMillis()) } catch (e: Exception) { }
        }
        GitHubSession.store = PrefsGitHubStore(this)
        GitHubSession.store?.let { DebugGitHubSeed.apply(this, it) }
        // Proof builds only (local sync stub): use the same real stored-token path without a browser.
        if (BuildConfig.MOCK_BASE_URL.isNotBlank() && GitHubSession.store?.token().isNullOrBlank()) {
            GitHubSession.store?.saveToken("proof-local-token")
            GitHubSession.store?.saveLogin("proof-local")
            GitHubSession.store?.saveScopes("repo")
        }
        CloudStore.prefs = CloudPrefs(this)
        try {
            val meta = packageManager.getApplicationInfo(packageName, android.content.pm.PackageManager.GET_META_DATA).metaData
            val ghBase = meta?.getString("rook.github.api") ?: ""
            if (ghBase.startsWith("http")) GitHubSession.apiBase = ghBase
        } catch (e: Exception) { }
        McpStore.prefs = McpPrefs(this)
        SyncManager.setup(this, db) { store.isIncognito() }
        OwnEmailRuntime.init(this)
        if (!store.isIncognito() && store.mode == Mode.NORMAL) {
            lifecycleScope.launch(Dispatchers.IO) {
                try { OwnEmailRuntime.service().ensureInbox() } catch (e: Exception) { }
            }
        }
        SyncHooks.onLocalChange = { SyncManager.requestSync() }
        SyncManager.onPulled = {
            if (!store.isIncognito() && store.mode == Mode.NORMAL) {
                OwnEmailRuntime.onPulled()
            }
            if (!store.isIncognito() && store.mode == Mode.NORMAL && !busy) {
                syncActiveBot()
                refreshOpenTasks()
                if (browser == null) {
                    loadActiveChat()
                    adapter.bind(store.items())
                }
                try { HandoffRuntime.applySaved(this, db) } catch (e: Exception) { }
                refreshBackgroundRuns()
            }
        }
        approvalRegistry = ApprovalRegistry()
        ApprovalBridge.registry = approvalRegistry
        val gate = ApprovalGate(
            db, { store.isIncognito() },
            ruleStore = db,
            onAuto = { line, outcome -> onAutoReview(line, outcome) },
            reviewer = { req -> reviewerReply(req) },
            alwaysAllowStore = db
        ) { req, rec -> showApproval(req, rec) }
        approvalGate = gate
        ApprovalBridge.gate = gate

        adapter = ChatAdapter()
        adapter.onSaveSkill = { draft -> saveSkillFromDraft(draft) }
        adapter.onOfferSkillSave = { index, draft -> dismissSkillOffer(index); saveSkillFromDraft(draft) }
        adapter.onOfferSkillDismiss = { index -> dismissSkillOffer(index) }
        adapter.previewLoader = { name -> fileStore.find(name)?.let { MediaRules.previewFor(it) } }
        adapter.onSuggestionAdd = { id -> onSuggestionAdd(id) }
        adapter.onSuggestionDismiss = { id -> onSuggestionDismiss(id) }
        adapter.onCopyText = { text -> copyBubbleText(text) }
        adapter.onRetryItem = { index -> retryFrom(index) }
        adapter.onShareText = { text -> shareBubbleText(text) }
        adapter.onSharePage = { text -> sharePageFromAnswer(text) }
        adapter.onSaveResult = { text -> saveResultToLibrary(text) }
        adapter.onDeleteItem = { index -> deleteBubble(index) }
        adapter.onVisionSwitch = { key -> onVisionSwitchTapped(key) }
        chatList.layoutManager = LinearLayoutManager(this)
        chatList.adapter = adapter
        chatList.addOnScrollListener(object : RecyclerView.OnScrollListener() {
            override fun onScrolled(recyclerView: RecyclerView, dx: Int, dy: Int) {
                val away = recyclerView.canScrollVertically(1)
                val btn = jumpLatestButton ?: return
                if (!away) btn.visibility = View.GONE
                else if (dy > 0 || btn.visibility != View.VISIBLE) btn.visibility = View.VISIBLE
            }
        })
        jumpLatestButton?.setOnClickListener { scrollToBottom() }
        adapter.imageLoader = { name -> fileStore.find(name) }
        adapter.onSuggestion = { text ->
            input.setText(text)
            input.requestFocus()
            scrollToBottom()
        }
        adapter.onOpenPhoneSettings = { openPhoneSettings() }
        adapter.onOpenFile = { name -> openFileViewer(name) }
        adapter.onOpenVideoSettings = { openVideoSettings() }
        adapter.onVideoSave = { id -> Toast.makeText(this, "Saved in this bot's Library.", Toast.LENGTH_SHORT).show() }
        adapter.onVideoShare = { name ->
            val f = fileStore.find(name)?.takeIf { it.exists() }
            if (f == null) Toast.makeText(this, "That clip is no longer in Rook's folder.", Toast.LENGTH_SHORT).show()
            else { val r = FileIntents.share(this, f); if (r.startsWith("Could not")) Toast.makeText(this, r, Toast.LENGTH_LONG).show() }
        }
        adapter.onVideoOpen = { name ->
            val f = fileStore.find(name)?.takeIf { it.exists() }
            if (f == null) Toast.makeText(this, "That clip is no longer in Rook's folder.", Toast.LENGTH_SHORT).show()
            else { val r = FileIntents.open(this, f); if (r.startsWith("Could not") || r.startsWith("No app")) Toast.makeText(this, r, Toast.LENGTH_LONG).show() }
        }
        adapter.onSheetAction = { kind, name ->
            if (!busy) {
                val prompt = if (kind == "extract") "Extract the table from $name" else "Summarize this sheet: $name"
                sendInternal(inputText = prompt, attachments = emptyList(), defaultPrompt = prompt, shownOverride = prompt)
            }
        }
        adapter.onShareFile = { name ->
            val f = fileStore.find(name)
            if (f == null) Toast.makeText(this, "No file named $name.", Toast.LENGTH_SHORT).show()
            else {
                if (store.isIncognito()) internalNavigation = true
                val r = FileIntents.share(this, f)
                if (r.startsWith("Could not")) {
                    internalNavigation = false
                    Toast.makeText(this, r, Toast.LENGTH_LONG).show()
                }
            }
        }
        adapter.onApprovalDecide = { id, approve -> decideApproval(id, approve) }
        adapter.onApprovalAlways = { id -> decideApproval(id, true, always = true) }
        adapter.onOpenHandoff = { botId -> openHandoffChat(botId) }
        adapter.onHandoffCancel = { hid ->
            if (hid.isNotBlank()) HandoffRuntime.cancelAsync(this, db, hid, MachineIdentity.id(this))
        }
        adapter.onMachineRetry = { id, here ->
            val old = findRunForMachineRetry(id)
            if (old != null && !busy) {
                val now = System.currentTimeMillis()
                val current = MachineRuntime.local(this, db, now)
                val list = MachineRuntime.all(this, db, now)
                val own = list.firstOrNull { it.id == current.id } ?: current
                val oldHandoff = if (old.handoffId.isNotBlank()) try { db.handoff(old.handoffId) } catch (e: Exception) { null } else null
                if (oldHandoff != null && HandoffRules.retryOffers(oldHandoff)) {
                    val target = if (here) own else db.machine(oldHandoff.targetMachineId)
                    if (here || (target != null && !target.deleted && MachineRules.reachable(target, now))) {
                        store.items().removeAll { it is UiItem.Agent && it.retryRunId == id }
                        runStepIndex.remove(id)
                        if (here) {
                            db.clearRunHandoff(old.id)
                            db.restartRun(old.id, own.id, own.name, MachineRules.CHOICE_THIS, "You picked ${own.name}. Retry here.", now)
                            RunWorker.enqueue(applicationContext, old.id)
                            store.items().add(UiItem.Step("working in the background", StepState.RUNNING, note = RunQueueRules.RUNNING_LINE))
                            runStepIndex[old.id] = store.items().size - 1
                        } else {
                            val t = target!!
                            val settings = JSONObject().apply {
                                put("source", "chat"); put("botId", old.botId); put("botName", old.botName)
                            }
                            val newRunId = HandoffRuntime.createHandoffRun(
                                this, db, old.botId, old.botName, old.prompt,
                                old.machineChoice.ifBlank { t.id }, "You picked ${t.name}.", settings, t, current, now, old.source.ifBlank { "chat" }
                            )
                            val newH = db.run(newRunId)?.handoffId.orEmpty()
                            store.items().add(UiItem.Step("Waiting for ${t.name}", StepState.RUNNING, note = "On ${t.name} · Queued at ${MachineRules.stamp(now)}", cancelHandoffId = newH))
                            runStepIndex[newRunId] = store.items().size - 1
                        }
                        adapter.notifyDataSetChanged()
                        scrollToBottom()
                        mainHandler.removeCallbacks(runPoll)
                        mainHandler.postDelayed(runPoll, 900)
                    } else {
                        Toast.makeText(this, (target?.name ?: oldHandoff.targetMachineName.ifBlank { "That machine" }) + " is not reachable now.", Toast.LENGTH_SHORT).show()
                    }
                } else {
                    val target = if (here) own else db.machine(old.machineId)
                    if (here || (target != null && !target.deleted && MachineRules.reachable(target, now))) {
                        val t = target!!
                        val next = MachineRules.retryOn(old, t, now, if (here) MachineRules.CHOICE_THIS else old.machineChoice.ifBlank { t.id })
                        db.restartRun(old.id, next.machineId, next.machineName, next.machineChoice, next.machineReason, now)
                        store.items().removeAll { it is UiItem.Agent && it.retryRunId == id }
                        runStepIndex.clear()
                        if (next.machineId == own.id) RunWorker.enqueue(applicationContext, old.id)
                        store.items().add(UiItem.Step("working in the background", StepState.RUNNING, note = RunQueueRules.RUNNING_LINE))
                        runStepIndex[old.id] = store.items().size - 1
                        adapter.notifyDataSetChanged()
                        scrollToBottom()
                        mainHandler.removeCallbacks(runPoll)
                        mainHandler.postDelayed(runPoll, 900)
                    } else {
                        Toast.makeText(this, (target?.name ?: "That machine") + " is not reachable now.", Toast.LENGTH_SHORT).show()
                    }
                }
            }
        }
        adapter.onDraftEdit = { id, body ->
            findDraftCard(id)?.let { card ->
                persistDraftUpdate(DraftCards.edit(card, body, System.currentTimeMillis()))
            }
        }
        adapter.onDraftDiscard = { id ->
            findDraftCard(id)?.let { card ->
                persistDraftUpdate(DraftCards.discard(card, System.currentTimeMillis()))
            }
        }
        adapter.onDraftSend = { id ->
            val card = findDraftCard(id)
            val canSend = card != null && card.kind != DraftCards.KIND_SECRET &&
                (card.status == DraftCards.STATUS_DRAFT || card.status == DraftCards.STATUS_ERROR) &&
                draftSendingIds.add(id)
            if (canSend && card != null) {
                lifecycleScope.launch {
                    val updated = withContext(Dispatchers.IO) { draftSender.send(card) }
                    withContext(Dispatchers.Main) {
                        draftSendingIds.remove(id)
                        persistDraftUpdate(updated)
                    }
                }
            }
        }
        adapter.onDraftSecret = { id, value ->
            val card = findDraftCard(id)
            if (card != null && card.kind == DraftCards.KIND_SECRET &&
                (card.status == DraftCards.STATUS_DRAFT || card.status == DraftCards.STATUS_ERROR)) {
                val clean = value
                lifecycleScope.launch {
                    val updated = withContext(Dispatchers.IO) { draftSender.saveSecret(card, clean) }
                    withContext(Dispatchers.Main) { persistDraftUpdate(updated) }
                }
            }
        }
        adapter.onBrowserTakeOver = { browser?.takeOver() }
        adapter.onBrowserDone = { browser?.doneIn() }
        adapter.onBrowserExpand = { openBrowserSheet() }
        adapter.onVaultFill = { handleVaultFill() }
        adapter.onBrowserSlot = { slot ->
            browserSlot = slot
            browser?.let { syncBrowserAttachment() }
        }
        adapter.onBrowserRecycled = { slot ->
            if (!browserExpanded && slot === browserSlot) {
                browser?.detach()
                browserSlot = null
            }
        }
        CloudBridge.progress = { label -> runOnUiThread { showCloudProgress(label) } }
        CloudBridge.notice = { text -> appendAssistantLine(text) }
        adapter.onAskAnswer = { id, answer ->
            AskBridge.registry.answer(id, answer)
            val idx = store.items().indexOfFirst { it is UiItem.Ask && it.id == id }
            if (idx >= 0) {
                (store.items()[idx] as UiItem.Ask).answer = answer
                adapter.notifyItemChanged(idx)
            }
            scrollToBottom()
        }

        // Pad the whole screen for the status bar, nav bar, cutout and keyboard.
        // When the keyboard opens the inset grows, so the input row and Send button rise with it.
        Ui.applyEdgeToEdge(this, root, contentView, listOf(updateCard, whatsNewCard)) {
            scrollToBottom()
            applyBrowserSheetInsets()
        }

        BrowserBridge.launch = { url ->
            runOnUiThread { openBrowserUrl(url) }
        }
        BrowserBridge.previewLauncher = { displayUrl, html ->
            runOnUiThread { openPreviewHtml(displayUrl, html) }
        }
        JobBridge.scheduleFn = { whenText, what ->
            val now = System.currentTimeMillis()
            val parsed = TimePhrase.parse(whenText, now, fastTest = debugJobFast())
            if (parsed is WhenParse.Ok && parsed.periodic) {
                val cal = java.util.Calendar.getInstance()
                cal.timeInMillis = parsed.runAt
                val daily = parsed.intervalMinutes >= 1440 && parsed.intervalMinutes % 1440 == 0L
                val r = Routine(
                    id = 0, name = RoutineRules.oneLine(what, 40), what = what,
                    trigger = if (daily) "DAILY" else "MINUTES",
                    everyMinutes = parsed.intervalMinutes,
                    atHour = cal.get(java.util.Calendar.HOUR_OF_DAY), atMinute = cal.get(java.util.Calendar.MINUTE),
                    botId = if (store.isIncognito()) BotRules.ROOK_ID else activeBot.id,
                    createdAt = now
                )
                val sched = RoutineScheduler(db, RoutineWorkManagerOps, abliterated = { store.isIncognito() })
                kotlinx.coroutines.runBlocking { sched.save(r) }
            } else {
                JobScheduler(db, WorkManagerOps, fastTest = debugJobFast()).also { it.channelId = activeChannelId }.schedule(whenText, what)
            }
        }
        JobBridge.permissionFn = { ensureJobNotificationPermission() }
        fun timerScheduler() = TimerScheduler(
            db, TimerAlarmOps,
            abliterated = { store.mode == Mode.ABLITERATED || store.isIncognito() },
            notifyNow = { t -> Notifier.postTimer(this@MainActivity, t.id, t.text, t.kind != "once") }
        )
        TimerBridge.addFn = { whenText, what ->
            if (store.mode == Mode.ABLITERATED || store.isIncognito()) {
                "Not saved: Abliterated mode never sets timers. Switch to Normal to set one."
            } else {
                var result = timerScheduler().add(whenText, what)
                if (!result.startsWith("Error")) {
                    val allowed = ensureTimerNotificationPermission()
                    if (!allowed) result += " Notification permission is off, so the reminder will not show until you allow notifications."
                }
                result
            }
        }
        TimerBridge.listFn = { timerScheduler().list() }
        TimerBridge.cancelFn = { arg -> timerScheduler().cancel(arg) }
        ClockAlarmBridge.setFn = { request, abliterated ->
            val launcher = AndroidClockLauncher(applicationContext)
            val outcome = withContext(Dispatchers.IO) { ClockAlarmRunner.run(request, launcher, abliterated) }
            Log.i(
                "RookClock",
                "result type=${request.type} ok=${outcome.ok} fallback=${outcome.usedFallback} " +
                    "no_clock=${outcome.noClockApp} card=${outcome.cardText ?: ""}"
            )
            if (outcome.ok && outcome.cardText != null) {
                withContext(Dispatchers.Main) {
                    store.items().add(UiItem.ClockCard(outcome.cardText))
                    notifyAndScroll()
                    Log.i("RookClock", "card added index=${store.items().lastIndex} size=${store.items().size} mode=${store.mode}")
                }
            }
            ClockSetResult(outcome.toolText, outcome.ok, outcome.cardText)
        }
        NotifyBridge.post = { title, text ->
            when {
                store.mode != Mode.NORMAL || store.isIncognito() -> "Notifications are off in Abliterated mode."
                !activeBot.notify -> "Notifications are off for ${activeBot.name}."
                !ensureNotificationPermission() -> "Notification permission was refused, so I could not post a notification."
                else -> withContext(Dispatchers.Main) { Notifier.post(this@MainActivity, title, text, activeBot.id) }
            }
        }
        ShareBridge.launch = { file ->
            if (store.isIncognito()) internalNavigation = true
            FileIntents.share(this, file)
        }
        AskBridge.show = { id, question ->
            runOnUiThread {
                store.items().add(UiItem.Ask(id, question))
                notifyAndScroll()
                notifyBotEvent(BotNotifyRules.QUESTION, "${activeBot.name} has a question", question)
            }
        }
        AttachBridge.pick = { pickAttachments()?.attachments?.firstOrNull() }

        settingsButton.setOnClickListener { openSettings() }
        approvalsButton.setOnClickListener { openApprovalInbox() }
        updateButton.setOnClickListener {
            if (updateCheckFailed) {
                updateCheckFailed = false
                updateCard.visibility = View.GONE
                maybeCheckForUpdate("retry")
                return@setOnClickListener
            }
            if (pendingUpdate != null && Updater.needsInstallPermission(this)) {
                updateStatus.setTextColor(Palettes.forMode(store.mode).textSecondary)
                updateStatus.text = "Rook needs permission to install updates. Tap Allow installs, turn it on, then come back here."
                updateButton.text = "Allow installs"
                if (!Updater.openInstallPermission(this)) {
                    updateStatus.setTextColor(Palettes.forMode(store.mode).errorText)
                    updateStatus.text = "Could not open the install permission page."
                }
            } else {
                startUpdate()
            }
        }
        updateSkipButton.setOnClickListener { skipPendingUpdate() }
        whatsNewClose.setOnClickListener { whatsNewCard.visibility = View.GONE }
        whatsNewRelease.setOnClickListener {
            try {
                startActivity(Intent(Intent.ACTION_VIEW, android.net.Uri.parse(Updater.releaseUrl(BuildConfig.VERSION_NAME))))
            } catch (e: Exception) { }
        }
        titleText.setOnClickListener { openSideMenu() }
        titleText.setOnLongClickListener {
            if (!store.isIncognito()) { openRenameSessionDialog(); true } else false
        }
        pausedResume.setOnClickListener {
            if (busy) { Toast.makeText(this, "Wait for the current task to finish first.", Toast.LENGTH_SHORT).show() }
            else {
                val b = activeBot
                db.setBotPaused(b.id, false)
                BotAutomationOps.applyPause(this, db, b.id, false)
                SyncHooks.saved()
                activeBot = db.bot(b.id) ?: b.copy(paused = false)
                updateBotTitle()
                Toast.makeText(this, BotPauseRules.resumeLine(activeBot.name), Toast.LENGTH_SHORT).show()
            }
        }
        titleText.contentDescription = "Menu. Tap for bots, past chats, Automations and Library."
        scheduledButton.setOnClickListener { openTools() }
        filesButton.setOnClickListener { openFiles() }
        PhoneBridge.enabledCheck = { PhoneAccessibilityService.isEnabled(this) }
        PhoneBridge.service = PhoneAccessibilityService.instance
        PhoneBridge.onWorkingChanged = { working ->
            runOnUiThread {
                stopButton.visibility = if (working) View.VISIBLE else View.GONE
            }
        }
        stopButton.setOnClickListener {
            stoppedByUser = true
            PhoneBridge.halt()
            setVoiceStatus("Stopping screen control...", false)
            activeJob?.cancel()
        }
        speakerButton.setOnClickListener {
            val next = !VoicePrefs.speakerEnabled(this)
            VoicePrefs.setSpeakerEnabled(this, next)
            if (!next) {
                stopSpeaking()
                setVoiceStatus("Voice off. Answers will not be read aloud.", false)
            } else {
                setVoiceStatus("Voice on. Answers will be read aloud.", false)
            }
            updateSpeakerButton()
            styleVoiceControls(Palettes.forMode(store.mode), resources.displayMetrics.density)
        }
        micButton.setOnClickListener { }
        micButton.setOnTouchListener { v, event ->
            when (event.actionMasked) {
                MotionEvent.ACTION_DOWN -> {
                    v.isPressed = true
                    onMicDown()
                    true
                }
                MotionEvent.ACTION_UP -> {
                    v.isPressed = false
                    v.performClick()
                    onMicUp()
                    true
                }
                MotionEvent.ACTION_CANCEL -> {
                    v.isPressed = false
                    cancelListening()
                    true
                }
                else -> false
            }
        }
        updateSpeakerButton()
        normalButton.setOnClickListener { requestMode(Mode.NORMAL) }
        abliteratedButton.setOnClickListener { requestMode(Mode.ABLITERATED) }
        abliteratedResetButton.setOnClickListener { showRestartAbliteratedConfirm() }
        sendButton.setOnClickListener { send() }
        recordButton.setOnClickListener { toggleRecording() }
        routinesButton.setOnClickListener {
            if (store.mode != Mode.NORMAL || store.isIncognito()) {
                Toast.makeText(this, TaughtRoutineRules.ABL_OFF, Toast.LENGTH_SHORT).show()
            } else {
                internalNavigation = true
                startActivity(Intent(this, RoutinesActivity::class.java)
                    .putExtra("mode", store.mode.name).putExtra("bot_id", activeBot.id).putExtra("channel_id", activeChannelId))
            }
        }
        attachButton.setOnClickListener {
            lifecycleScope.launch {
                val pack = pickWithChooser()
                if (pack != null) {
                    if (pack.error != null) {
                        store.items().add(UiItem.Agent(pack.error, true))
                        notifyAndScroll()
                    } else if (pack.attachments.isNotEmpty()) {
                        pendingAttachments = pack.attachments
                        pendingPrompt = pack.prompt
                        updateAttachStatus()
                    }
                }
            }
        }
        attachStatus.setOnClickListener {
            pendingAttachments = emptyList()
            pendingPrompt = ""
            updateAttachStatus()
        }
        openTaskContinue.setOnClickListener {
            val open = memory.openTasks()
            if (open.isNotEmpty() && !busy) {
                input.setText(open.first().text)
                input.requestFocus()
                scrollToBottom()
            }
        }
        input.setOnEditorActionListener { _, actionId, _ ->
            if (actionId == EditorInfo.IME_ACTION_SEND) {
                send()
                true
            } else false
        }
        input.setOnFocusChangeListener { _, hasFocus ->
            inputBar.background = terminalInputBackground(Palettes.forMode(store.mode), resources.displayMetrics.density, hasFocus)
            if (hasFocus) scrollToBottom()
        }
        incognitoBadge.setOnClickListener {
            if (store.isIncognito()) {
                Ui.bottomSheet(
                    this,
                    Palettes.forMode(store.mode),
                    "Incognito session",
                    "Nothing from this chat is saved. Chat, temporary files and browser data are deleted when you leave Abliterated mode or close the app.",
                    "Got it"
                )
            }
        }

        // Restore the active bot's saved Normal chat. In-memory only for incognito.
        loadActiveChat()
        if (!BuiltInKeys.hasAny()) {
            store.items().add(
                UiItem.Agent(
                    "This build has no built-in model key, so Normal mode cannot answer. " +
                        "Rebuild with the key secrets set, or set a custom endpoint in Settings and use Abliterated mode.",
                    true
                )
            )
        }

        applyMode(animate = false)
        refreshOpenTasks()
        handleIntent(intent)
        checkPendingInstallResult()
        maybeShowWhatsNewCard()
        maybeCheckForUpdate("open")
    }

    override fun onNewIntent(intent: Intent) {
        super.onNewIntent(intent)
        setIntent(intent)
        handleIntent(intent)
        if (intent.getBooleanExtra("lrw_run_now", false)) {
            intent.removeExtra("lrw_run_now")
            mainHandler.post {
                if (!store.isIncognito() && store.mode == Mode.NORMAL) runLrwNow()
            }
        }
        if (intent.hasExtra("show_step_index")) {
            mainHandler.postDelayed({ handleShowStep(intent) }, 350L)
        }
    }

    override fun onResume() {
        super.onResume()
        internalNavigation = false
        // Hidden while the opaque lock shield is up.
        root.visibility = if (AppLockPrefs.enabled(this) && AppLock.machine.isCovered) View.INVISIBLE else View.VISIBLE
        // A chat task may have finished while Settings or the browser was open.
        syncActiveBot()
        applyMode(animate = false)
        refreshApprovalUi()
        maybeShowWhatsNewCard()
        checkPendingInstallResult()
        val nowResume = System.currentTimeMillis()
        val manualPending = UpdatePrefs.manualCheckPending(this)
        if (manualPending) {
            UpdatePrefs.setManualCheckPending(this, false)
            maybeCheckForUpdate("manual")
        } else if (UpdateRules.shouldCheck(nowResume, UpdatePrefs.lastCheck(this), leftAtMs, busy, updateBusy || updateCheckRunning)) {
            maybeCheckForUpdate(if (leftAtMs > 0L && nowResume - leftAtMs >= UpdateRules.AWAY_MS) "return" else "resume")
        } else {
            maybeShowPendingUpdate()
        }
        if (pendingUpdate != null && updateCard.visibility == View.VISIBLE && !updateBusy && updateButton.text == "Allow installs" && !Updater.needsInstallPermission(this)) {
            showUpdateCard(pendingUpdate!!)
        }
        if (!store.isIncognito() && store.mode == Mode.NORMAL && !busy) {
            // Keep a clock card and its step visible after returning from the Clock app.
            if (store.items().none { it is UiItem.ClockCard }) {
                loadActiveChat()
                adapter.bind(store.items())
            }
        }
        refreshOpenTasks()
        val target = openResultId
        deliverPendingResults(target)
        if (target > 0) openResultId = -1L
        refreshBackgroundRuns()
        refreshVideoCards()
        mainHandler.removeCallbacks(videoPoll)
        if (store.mode == Mode.NORMAL && !store.isIncognito()) mainHandler.postDelayed(videoPoll, 1500)
        mainHandler.removeCallbacks(runPoll)
        if (store.mode == Mode.NORMAL && !store.isIncognito()) mainHandler.postDelayed(runPoll, 900)
        mainHandler.removeCallbacks(resultPoll)
        mainHandler.postDelayed(resultPoll, 1500)
        if (!store.isIncognito() && store.mode == Mode.NORMAL) {
            try { MachineRuntime.local(this, db) } catch (e: Exception) { }
            mainHandler.removeCallbacks(machinePoll)
            mainHandler.postDelayed(machinePoll, 250)
        }
        if (!store.isIncognito()) {
            SyncManager.pull()
            mainHandler.removeCallbacks(syncPoll)
            mainHandler.postDelayed(syncPoll, SyncRules.INTERVAL_MS)
        }
        // Local Reach Workshop daily schedule check and closed-app alarm.
        if (!store.isIncognito() && store.mode == Mode.NORMAL) {
            try {
                val ws = lrwStore.load()
                LrwAlarmScheduler.schedule(this, ws)
                showAutoRunIfNew()
            } catch (e: Exception) { }
        }
        if (intent.hasExtra("show_step_index")) {
            mainHandler.postDelayed({ handleShowStep(intent) }, 350L)
        }
        maybeAutoStartLrw()
        mainHandler.removeCallbacks(lrwPoll)
        mainHandler.postDelayed(lrwPoll, 30_000)
        updateAlarmBanner()
        mainHandler.removeCallbacks(alarmTick)
        mainHandler.postDelayed(alarmTick, 1000)
    }

    override fun onPause() {
        leftAtMs = System.currentTimeMillis()
        mainHandler.removeCallbacks(resultPoll)
        mainHandler.removeCallbacks(runPoll)
        mainHandler.removeCallbacks(videoPoll)
        mainHandler.removeCallbacks(syncPoll)
        mainHandler.removeCallbacks(lrwPoll)
        mainHandler.removeCallbacks(alarmTick)
        browser?.flushCookies()
        super.onPause()
    }

    override fun onStop() {
        super.onStop()
        closeSideMenu()
        closePalette()
        // Leaving the app (not just opening our own browser or settings) ends the incognito session.
        if (!internalNavigation) {
            if (store.isIncognito()) {
                wipeIncognitoSession()
            } else if (store.history().size != loggedMessageCount) {
                memory.logSession()
                loggedMessageCount = store.history().size
            }
        }
        internalNavigation = false
    }

    override fun onDestroy() {
        BrowserBridge.launch = null
        BrowserBridge.previewLauncher = null
        mainHandler.removeCallbacks(lrwPoll)
        mainHandler.removeCallbacks(runPoll)
        mainHandler.removeCallbacks(machinePoll)
        adapter.onMachineRetry = null
        adapter.onHandoffCancel = null
        adapter.onBrowserTakeOver = null
        adapter.onBrowserDone = null
        adapter.onBrowserExpand = null
        adapter.onBrowserSlot = null
        adapter.onBrowserRecycled = null
        adapter.onVaultFill = null
        closeInChatBrowser()
        closeBrowserSheet(reattach = false)
        browser?.destroy()
        browser = null
        if (BrowserBridge.host is InChatBrowser) BrowserBridge.host = null
        NotifyBridge.post = null
        ShareBridge.launch = null
        adapter.onOpenFile = null
        adapter.onShareFile = null
        adapter.onSheetAction = null
        adapter.onSuggestion = null
        adapter.onSaveSkill = null
        adapter.onOfferSkillSave = null
        adapter.onOfferSkillDismiss = null
        adapter.onSuggestionAdd = null
        adapter.onSuggestionDismiss = null
        adapter.previewLoader = null
        adapter.onCopyText = null
        adapter.onRetryItem = null
        adapter.onShareText = null
        adapter.onSharePage = null
        adapter.onSaveResult = null
        adapter.onDeleteItem = null
        adapter.onVisionSwitch = null
        adapter.imageLoader = null
        AskBridge.show = null
        adapter.onApprovalDecide = null
        adapter.onApprovalAlways = null
        CloudBridge.progress = null
        SyncHooks.onLocalChange = null
        SyncManager.onPulled = null
        CloudBridge.notice = null
        ApprovalBridge.gate = null
        approvalGate = null
        approvalRegistry.cancelAll()
        AttachBridge.pick = null
        PhoneBridge.enabledCheck = { false }
        PhoneBridge.onWorkingChanged = null
        PhoneBridge.endJob()
        mainHandler.removeCallbacksAndMessages(null)
        JobBridge.scheduleFn = null
        JobBridge.permissionFn = null
        TimerBridge.addFn = null
        TimerBridge.listFn = null
        TimerBridge.cancelFn = null
        ClockAlarmBridge.setFn = null
        listening = false
        try {
            recognizer?.destroy()
        } catch (e: Exception) {
        }
        recognizer = null
        try {
            ttsSpeaker?.shutdown()
        } catch (e: Exception) {
        }
        ttsSpeaker = null
        if (store.isIncognito()) {
            closeInChatBrowser()
            AskBridge.registry.cancelAll()
            PhoneBridge.halt()
            PhoneBridge.endJob()
            activeTeam?.shutdown()
            activeTeam = null
            try { activeJob?.cancel() } catch (e: Exception) { }
            activeJob = null
            stopSpeaking()
        }
        // Nothing from Abliterated mode may survive the Activity: transcript, context and temp files.
        if (::fileStore.isInitialized) AbliteratedRules.destroy(store, fileStore.tempDir)
        store.onActivityDestroyed()
        super.onDestroy()
    }

    /** Back or any finish: Abliterated chat, context and temp files go now. */
    override fun finish() {
        if (::fileStore.isInitialized && (store.isIncognito() || fileStore.hasTempFiles())) {
            if (store.isIncognito()) wipeIncognitoSession() else fileStore.wipeTemp()
        }
        super.finish()
    }

    /** One plain step line for every automatic rule decision. */
    private fun onAutoReview(line: String, outcome: String) {
        runOnUiThread {
            if (store.mode != Mode.NORMAL || store.isIncognito()) return@runOnUiThread
            store.items().add(UiItem.Step(line, if (outcome == AutoReviewRules.APPROVE) StepState.DONE else StepState.FAILED))
            notifyAndScroll()
        }
    }

    /** Posts a result, question or approval notification only while Rook is in the background and the bot allows it. */
    private fun notifyBotEvent(event: String, title: String, text: String) {
        if (RookApp.isForeground) return
        val bot = activeBot
        if (!BotNotifyRules.shouldNotify(store.mode, store.isIncognito(), bot.notify)) return
        if (!BotNotifyRules.allows(this, bot.id, event)) return
        try { Notifier.post(this, title, text.take(240), bot.id) } catch (e: Exception) { }
    }

    /** Shows an approval card in chat and waits for Approve or Deny. Called by the approval gate. */
    private suspend fun showApproval(req: ApprovalRequest, rec: ApprovalRecord): Boolean {
        val uiId = if (rec.id > 0) rec.id else approvalRegistry.newTransientId()
        val d = approvalRegistry.register(uiId)
        notifyBotEvent(BotNotifyRules.APPROVAL, "${activeBot.name} needs approval", req.action)
        val offer = if (store.isIncognito()) null else AlwaysAllowRules.offerForRequest(req)
        val alwaysLine = if (offer != null) AlwaysAllowRules.cardLine(req.botName.ifBlank { activeBot.name }, offer) else ""
        runOnUiThread {
            store.items().add(UiItem.Approval(uiId, req.action, req.target, req.detail, "waiting", rec.payload, restored = false, alwaysLine = alwaysLine))
            notifyAndScroll()
            refreshApprovalUi()
        }
        return try {
            d.await()
        } finally {
            approvalRegistry.decide(uiId, false)
        }
    }

    private fun openApprovalInbox() {
        internalNavigation = true
        startActivity(Intent(this, ApprovalInboxActivity::class.java).putExtra("mode", store.mode.name))
    }

    private fun approvalWaitingCount(): Int = try {
        if (store.isIncognito() || store.mode != Mode.NORMAL) 0 else db.waitingApprovalsAt(System.currentTimeMillis()).size
    } catch (e: Exception) { 0 }

    private fun refreshApprovalBadge() {
        val count = approvalWaitingCount()
        val visible = store.mode == Mode.NORMAL && count > 0
        if (!::approvalsButton.isInitialized) return
        approvalsButton.visibility = if (visible) View.VISIBLE else View.GONE
        approvalsBadge.visibility = if (visible) View.VISIBLE else View.GONE
        approvalsBadge.text = ApprovalsBadgeText(count)
        approvalsButton.contentDescription = if (visible) "Approvals, $count waiting" else "Approvals"
    }

    private fun ApprovalsBadgeText(count: Int): String = if (count > 99) "99+" else count.toString()

    /** Updates the top bar badge, side menu count and the approval card heading. */
    private fun refreshApprovalUi() {
        refreshApprovalBadge()
        if (!::adapter.isInitialized) return
        val count = approvalWaitingCount()
        val items = store.items()
        val byId = try { db.approvals().associateBy { it.id } } catch (e: Exception) { emptyMap() }
        for (i in items.indices) {
            val it = items[i]
            if (it is UiItem.Approval) {
                var notify = false
                val heading = if (count > 0) "Approval needed" + ApprovalInboxRules.badgeSuffix(count) else "Approval needed"
                if (it.waitingText != heading) { it.waitingText = heading; notify = true }
                if (it.id > 0) {
                    val dbStatus = byId[it.id]?.status
                    if (dbStatus != null && dbStatus != it.status) { it.status = dbStatus; notify = true }
                }
                if (notify) adapter.notifyItemChanged(i)
            }
        }
    }

    /** Approve, Deny or Always allow this tapped on an approval card. */
    private fun decideApproval(id: Long, approve: Boolean, always: Boolean = false) {
        val items = store.items()
        val idx = items.indexOfFirst { it is UiItem.Approval && it.id == id }
        if (idx < 0) return
        val item = items[idx] as UiItem.Approval
        if (item.status != "waiting") return
        var savedLine = ""
        if (always && !store.isIncognito()) {
            val offer = AlwaysAllowRules.offerFor(
                ApprovalPayload.tool(item.payload), ApprovalPayload.action(item.payload),
                ApprovalPayload.target(item.payload), ApprovalPayload.args(item.payload).toString()
            )
            if (offer != null) {
                val botId = ApprovalPayload.botId(item.payload)
                val botName = ApprovalPayload.botName(item.payload)
                if (db.addAlwaysAllowRule(botId, offer)) {
                    SyncHooks.saved()
                    savedLine = AlwaysAllowRules.chatLine(botName, offer)
                }
            }
        }
        item.status = if (approve) "approved" else "denied"
        adapter.notifyItemChanged(idx)
        if (id > 0) {
            try {
                val rec = db.approvals().firstOrNull { it.id == id }
                val now = System.currentTimeMillis()
                val status = if (approve) ApprovalInboxRules.STATUS_APPROVED else ApprovalInboxRules.STATUS_DENIED
                if (rec == null || rec.status == ApprovalInboxRules.STATUS_WAITING) db.setApprovalStatus(id, status, now)
                if (rec != null && rec.status == ApprovalInboxRules.STATUS_WAITING) {
                    db.addApprovalHistory(ApprovalHistoryEntry(0L, id, ApprovalPayload.action(item.payload), item.target, rec.botId, rec.botName, rec.chat, rec.risk, status, now))
                }
            } catch (e: Exception) { }
        }
        refreshApprovalUi()
        if (savedLine.isNotBlank()) appendAssistantLine(savedLine)
        val live = approvalRegistry.decide(id, approve)
        if (!live) {
            // Card restored after a restart: nothing is waiting in memory, so run or cancel it here.
            lifecycleScope.launch {
                val line = if (approve) {
                    val tool = ApprovalPayload.tool(item.payload)
                    if (tool.isBlank()) "Denied: cancelled — ${item.action}."
                    else {
                        try {
                            val tools = ToolRunner(
                                memory = memory,
                                files = fileStore,
                                agentName = "main",
                                depth = 0,
                                onFileMade = { file -> offerMadeFile(file) },
                                videoStart = { p, sec, src -> runVideoStart(p, sec, src) },
                                onSkillUsed = { },
                                libraryAdd = { b, k, t, r, p, at -> db.addLibrary(b, k, t, r, p, at).also { SyncHooks.saved() } },
                                lrwStore = lrwStore,
                                incognito = { store.isIncognito() },
                                onBlocked = { line -> permissionBlocked(line) }
                            )
                            val call = ToolCall(tool, ApprovalPayload.args(item.payload))
                            val res = withContext(Dispatchers.IO) {
                                ApprovalBridge.replayApproved { tools.run(call) }
                            }
                            res.text
                        } catch (e: Exception) {
                            "Error: " + (e.message ?: "the approved action failed.")
                        }
                    }
                } else "Denied: cancelled — ${item.action}."
                appendAssistantLine(line)
            }
        }
        scrollToBottom()
    }

    /** One cloud progress line at a time in chat: queued, running, done or failed. */
    private fun showCloudProgress(label: String) {
        if (store.isIncognito() || store.mode != Mode.NORMAL) return
        val items = store.items()
        val state = when {
            label.contains("failed", true) -> StepState.FAILED
            label.contains("done", true) -> StepState.DONE
            else -> StepState.RUNNING
        }
        if (cloudStepIndex >= 0 && cloudStepIndex < items.size && items[cloudStepIndex] is UiItem.Step) {
            items[cloudStepIndex] = UiItem.Step(label, state)
            adapter.notifyItemChanged(cloudStepIndex)
        } else {
            items.add(UiItem.Step(label, state))
            cloudStepIndex = items.size - 1
            notifyAndScroll()
        }
    }

    /** One clear chat line for a blocked app, Vault item or tool. The run log row is added by ToolRunner. */
    private fun permissionBlocked(line: String, mode: Mode = store.mode) {
        safeLog("BLOCKED: $line")
        runOnUiThread {
            if (store.mode == mode) {
                store.items().add(UiItem.Step(line, StepState.DONE, result = "", raw = ""))
                notifyAndScroll()
            }
        }
    }

    /** Adds a plain Rook line to the chat and saves it in Normal mode. */
    private fun appendAssistantLine(text: String) {
        runOnUiThread {
            store.items().add(UiItem.Agent(text))
            if (!store.isIncognito()) {
                store.history().add(ChatMessage("assistant", text))
                try { memory.saveMessage("assistant", text) } catch (e: Exception) { }
            }
            notifyAndScroll()
        }
    }

    /** Checks the public releases API on open and on return. Quiet on failure; never during work or in Abliterated. */
    private fun maybeCheckForUpdate(reason: String) {
        if (updateCheckRunning || updateBusy || busy) return
        if (store.isIncognito()) return
        updateCheckRunning = true
        val startedAt = System.currentTimeMillis()
        UpdatePrefs.setLastCheck(this, startedAt)
        lifecycleScope.launch {
            val result = withContext(Dispatchers.IO) { Updater.checkForUpdate() }
            updateCheckRunning = false
            val line = when (result) {
                is Updater.Check.Available -> "v${result.release.version} ready"
                is Updater.Check.None -> "up to date"
                is Updater.Check.Failed -> "failed"
            }
            try { Log.i("RookUpdate", "check ($reason) at $startedAt: $line") } catch (e: Exception) { }
            if (result is Updater.Check.Available) {
                updateCheckFailed = false
                UpdatePrefs.setLatestVersion(this@MainActivity, result.release.version)
                UpdatePrefs.setLastCheckError(this@MainActivity, "")
                if (UpdateRules.isSkipped(result.release.version, UpdatePrefs.skipped(this@MainActivity))) {
                    deferredUpdate = null
                } else if (UpdateRules.failureCardSuppressed(result.release.version, UpdatePrefs.failedVersion(this@MainActivity), UpdatePrefs.failedNoticeShown(this@MainActivity))) {
                    // The failed install card was already shown once; do not ask again on every launch.
                    deferredUpdate = null
                } else {
                    deferredUpdate = result.release
                    maybeShowPendingUpdate()
                }
            } else if (result is Updater.Check.None) {
                updateCheckFailed = false
                UpdatePrefs.setLatestVersion(this@MainActivity, BuildConfig.VERSION_NAME)
                UpdatePrefs.setLastCheckError(this@MainActivity, "")
                val failed = UpdatePrefs.failedVersion(this@MainActivity)
                if (failed.isNotEmpty() && !Updater.isNewer(failed, BuildConfig.VERSION_NAME)) UpdatePrefs.clearFailed(this@MainActivity)
            } else if (result is Updater.Check.Failed) {
                UpdatePrefs.setLastCheckError(this@MainActivity, result.error)
                if (!busy && !store.isIncognito()) {
                    updateCheckFailed = true
                    pendingUpdate = null
                    deferredUpdate = null
                    val p = Palettes.forMode(store.mode)
                    updateTitle.text = "Could not check for updates"
                    updateStatus.setTextColor(p.errorText)
                    updateStatus.text = result.error
                    updateButton.text = "Retry"
                    updateButton.isEnabled = true
                    updateSkipButton.visibility = View.GONE
                    updateCard.visibility = View.VISIBLE
                    Ui.constrainCardToScreen(this@MainActivity, updateCard, updateScroll)
                }
            }
        }
    }

    /** Checks a pending APK install after returning from Android's installer or after a restart. */
    private fun checkPendingInstallResult() {
        val pending = UpdatePrefs.pendingInstall(this) ?: return
        if (!Updater.isNewer(pending.release.version, BuildConfig.VERSION_NAME)) {
            UpdatePrefs.clearPendingInstall(this)
            UpdatePrefs.clearFailed(this)
            return
        }
        val elapsed = System.currentTimeMillis() - pending.at
        if (elapsed in 0 until 1500L) {
            mainHandler.postDelayed({ if (!isFinishing && !isDestroyed) checkPendingInstallResult() }, 1600L)
            return
        }
        val reason = "The Android installer closed, but Rook is still version ${BuildConfig.VERSION_NAME}. Android did not install the update."
        UpdatePrefs.clearPendingInstall(this)
        UpdatePrefs.setFailed(this, pending.release.version, reason, false)
        if (store.isIncognito()) return
        if (busy) { deferredUpdate = pending.release; return }
        showFailureCard(pending.release, reason)
    }

    private fun maybeShowPendingUpdate() {
        val release = deferredUpdate ?: return
        if (busy || updateBusy || store.isIncognito()) return
        if (UpdateRules.isSkipped(release.version, UpdatePrefs.skipped(this))) { deferredUpdate = null; return }
        if (UpdateRules.isFailedVersion(release.version, UpdatePrefs.failedVersion(this))) {
            if (UpdatePrefs.failedNoticeShown(this)) { deferredUpdate = null; return }
            showFailureCard(release, UpdatePrefs.failedError(this).ifBlank { "Update failed." })
            return
        }
        if (pendingUpdate?.version == release.version && updateCard.visibility == View.VISIBLE) return
        showUpdateCard(release)
    }

    private fun showFailureCard(release: Updater.Release, reason: String) {
        if (store.isIncognito()) return
        pendingUpdate = release
        deferredUpdate = null
        updateCheckFailed = false
        val p = Palettes.forMode(store.mode)
        updateTitle.text = "Update did not finish"
        updateStatus.setTextColor(p.errorText)
        updateStatus.text = reason
        updateButton.text = if (Updater.needsInstallPermission(this)) "Allow installs" else "Try again"
        updateButton.isEnabled = true
        updateSkipButton.visibility = View.GONE
        updateCard.visibility = View.VISIBLE
        Ui.constrainCardToScreen(this@MainActivity, updateCard, updateScroll)
        UpdatePrefs.setFailed(this, release.version, reason, true)
    }

    private fun showUpdateCard(release: Updater.Release) {
        if (store.isIncognito()) return
        pendingUpdate = release
        deferredUpdate = null
        val p = Palettes.forMode(store.mode)
        updateTitle.text = "Rook ${release.version} is ready"
        updateStatus.setTextColor(p.textSecondary)
        if (Updater.needsInstallPermission(this)) {
            updateStatus.text = "Rook needs permission to install updates. Tap Allow installs, turn it on, then come back here."
            updateButton.text = "Allow installs"
        } else {
            updateStatus.text = "Download size ${Updater.formatSize(release.size)}. Tap Update to install in place and keep your chats."
            updateButton.text = "Update"
        }
        updateCheckFailed = false
        updateButton.isEnabled = true
        updateSkipButton.visibility = View.VISIBLE
        updateSkipButton.isEnabled = true
        updateCard.visibility = View.VISIBLE
        Ui.constrainCardToScreen(this@MainActivity, updateCard, updateScroll)
    }

    private fun skipPendingUpdate() {
        val release = pendingUpdate ?: return
        UpdatePrefs.setSkipped(this, release.version)
        deferredUpdate = null
        pendingUpdate = null
        updateCard.visibility = View.GONE
    }

    /** One-time What's new card after an update. Bundled notes work offline. Normal mode only. */
    private fun maybeShowWhatsNewCard() {
        if (store.isIncognito()) {
            whatsNewCard.visibility = View.GONE
            return
        }
        val current = BuildConfig.VERSION_NAME
        val seen = UpdatePrefs.seenVersions(this)
        if (!UpdateRules.shouldShowWhatsNew(seen, current, false)) return
        if (whatsNewCard.visibility == View.VISIBLE) return
        // Notes come from the CHANGELOG.md copied into assets when present; bundled notes cover a cold start offline.
        val changelog = try { assets.open("CHANGELOG.md").bufferedReader().use { it.readText() } } catch (e: Exception) { "" }
        whatsNewTitle.text = "What's new in Rook $current"
        whatsNewBody.text = ReleaseNotes.body(current, changelog)
        whatsNewCard.visibility = View.VISIBLE
        Ui.constrainCardToScreen(this@MainActivity, whatsNewCard, whatsNewScroll)
        UpdatePrefs.setSeen(this, current)
    }

    /** Downloads the APK into app cache, then opens the Android installer. */
    private fun startUpdate() {
        val release = pendingUpdate ?: return
        if (updateBusy) return
        if (busy) {
            updateStatus.setTextColor(Palettes.forMode(store.mode).textSecondary)
            updateStatus.text = "A job is running. Wait for it to finish, then tap Update."
            return
        }
        updateBusy = true
        UpdatePrefs.clearFailed(this)
        updateButton.isEnabled = false
        updateButton.text = "Updating..."
        updateSkipButton.visibility = View.VISIBLE
        updateStatus.setTextColor(Palettes.forMode(store.mode).textSecondary)
        updateStatus.text = "Downloading Rook ${release.version}... 0%"
        lifecycleScope.launch {
            val dir = File(cacheDir, "updates")
            val apk = File(dir, "Rook-${release.version}.apk")
            var lastPct = -1L
            val err = withContext(Dispatchers.IO) {
                dir.mkdirs()
                dir.listFiles()?.forEach { if (it.name != apk.name) it.delete() }
                Updater.download(release.apkUrl, apk, release.sha256) { got, total ->
                    if (total > 0L) {
                        val pct = (got * 100L) / total
                        if (pct != lastPct) {
                            lastPct = pct
                            runOnUiThread {
                                if (!isFinishing && !isDestroyed) {
                                    updateStatus.text = "Downloading Rook ${release.version}... $pct%"
                                }
                            }
                        }
                    }
                }
            }
            if (err != null) {
                updateBusy = false
                UpdatePrefs.clearPendingInstall(this@MainActivity)
                UpdatePrefs.setFailed(this@MainActivity, release.version, err, true)
                showFailureCard(release, err)
                return@launch
            }
            if (Updater.needsInstallPermission(this@MainActivity)) {
                updateBusy = false
                updateButton.isEnabled = true
                updateButton.text = "Allow installs"
                updateSkipButton.visibility = View.VISIBLE
                updateStatus.setTextColor(Palettes.forMode(store.mode).textSecondary)
                updateStatus.text = "Rook needs permission to install updates. Tap Allow installs, turn it on, then come back here."
                return@launch
            }
            UpdatePrefs.setPendingInstall(this@MainActivity, release, System.currentTimeMillis())
            val installErr = withContext(Dispatchers.Main) { Updater.openInstaller(this@MainActivity, apk) }
            updateBusy = false
            updateButton.isEnabled = true
            if (installErr != null) {
                UpdatePrefs.clearPendingInstall(this@MainActivity)
                if (Updater.needsInstallPermission(this@MainActivity)) {
                    updateButton.text = "Allow installs"
                    updateStatus.setTextColor(Palettes.forMode(store.mode).errorText)
                    updateStatus.text = installErr
                } else {
                    UpdatePrefs.setFailed(this@MainActivity, release.version, installErr, true)
                    showFailureCard(release, installErr)
                }
            } else {
                updateStatus.setTextColor(Palettes.forMode(store.mode).textSecondary)
                updateStatus.text = "Opening the Android installer. Tap Install once."
                updateButton.text = "Update"
            }
        }
    }

    private fun openSettings() {
        internalNavigation = true
        startActivity(
            Intent(this, OptionsActivity::class.java)
                .putExtra("mode", store.mode.name)
        )
    }

    /** Opens the exact Android Accessibility settings page, where Corbin turns screen control on. */
    private fun openPhoneSettings() {
        internalNavigation = true
        try {
            startActivity(Intent(Settings.ACTION_ACCESSIBILITY_SETTINGS))
        } catch (e: Exception) {
            internalNavigation = false
            Toast.makeText(this, "Could not open Accessibility settings.", Toast.LENGTH_SHORT).show()
        }
    }

    /** Opens the in-app viewer. The file never goes to another app. */
    private fun openFileViewer(name: String) {
        val f = fileStore.find(name)
        if (f == null) {
            Toast.makeText(this, "No file named $name.", Toast.LENGTH_SHORT).show()
            return
        }
        if (store.isIncognito()) internalNavigation = true
        else try { db.recordFileOpen(f.name, System.currentTimeMillis()) } catch (e: Exception) { }
        try {
            startActivity(
                Intent(this, FileViewerActivity::class.java)
                    .putExtra("name", f.name)
                    .putExtra("mode", store.mode.name)
            )
        } catch (e: Exception) {
            internalNavigation = false
            Toast.makeText(this, "Could not open ${f.name}: ${e.message ?: "unknown error"}", Toast.LENGTH_LONG).show()
        }
    }

    /** Built-in free Kitani model; an optional custom endpoint overrides it. */
    private fun abliteratedEndpoint(): Endpoint? =
        CustomEndpointStore.endpoint(this) ?: BuiltInKeys.abliteratedEndpoint()

    /** Piece 49: one reviewer model call for a low-risk action. Null on any doubt, so the action waits. */
    private suspend fun reviewerReply(req: ApprovalRequest): String? {
        return try {
            val bot = db.bot(req.botId) ?: return null
            if (!AutoReviewRules.isReviewer(bot)) return null
            val resolved = BotModelAllowlist.resolve(BuiltInKeys.normalEndpoints(), bot, false)
            val ep = resolved.endpoints.firstOrNull() ?: return null
            val reply = client.chat(ep, AutoReviewRules.reviewerSystem(), listOf(ChatMessage("user", AutoReviewRules.reviewerPrompt(req))))
            reply
        } catch (e: Exception) {
            null
        }
    }

    /** Switches the launcher icon between the blue Normal rook and the red Abliterated rook. */
    private fun setLauncherIcon(mode: Mode) {
        try {
            val pm = packageManager
            val normal = ComponentName(this, "$packageName.LauncherNormal")
            val red = ComponentName(this, "$packageName.LauncherAbliterated")
            val wantNormal = mode == Mode.NORMAL
            val normalNow = pm.getComponentEnabledSetting(normal)
            val redNow = pm.getComponentEnabledSetting(red)
            // DEFAULT (0) means "use the manifest value": Normal is enabled by default, red is disabled.
            val normalOn = normalNow == PackageManager.COMPONENT_ENABLED_STATE_ENABLED ||
                normalNow == PackageManager.COMPONENT_ENABLED_STATE_DEFAULT
            val redOn = redNow == PackageManager.COMPONENT_ENABLED_STATE_ENABLED
            val desiredOn = PackageManager.COMPONENT_ENABLED_STATE_ENABLED
            val desiredOff = PackageManager.COMPONENT_ENABLED_STATE_DISABLED
            if (wantNormal) {
                if (!normalOn) pm.setComponentEnabledSetting(normal, desiredOn, PackageManager.DONT_KILL_APP)
                if (redOn) pm.setComponentEnabledSetting(red, desiredOff, PackageManager.DONT_KILL_APP)
            } else {
                if (!redOn) pm.setComponentEnabledSetting(red, desiredOn, PackageManager.DONT_KILL_APP)
                if (normalOn) pm.setComponentEnabledSetting(normal, desiredOff, PackageManager.DONT_KILL_APP)
            }
        } catch (e: Exception) {
            // Launcher switching is cosmetic. Chat never depends on it.
        }
    }

    private fun requestMode(newMode: Mode) {
        if (newMode == store.mode) return
        if (busy) {
            Toast.makeText(this, "Wait for the current task to finish first.", Toast.LENGTH_SHORT).show()
            return
        }
        if (newMode == Mode.ABLITERATED && db.activeRuns().isNotEmpty()) {
            Toast.makeText(this, "Wait for the background run to finish first.", Toast.LENGTH_SHORT).show()
            return
        }
        if (newMode == Mode.ABLITERATED && abliteratedEndpoint() == null) {
            // Abliterated mode stays off. Never fall back to the normal model.
            Ui.bottomSheet(
                this,
                Palettes.forMode(store.mode),
                "Abliterated mode is off",
                "Abliterated mode needs its built-in model key or a custom endpoint in Settings. It will not fall back to the normal model.",
                "Open Settings"
            ) { openSettings() }
            return
        }
        val leavingAbliterated = store.isIncognito()
        val hadTempFiles = fileStore.hasTempFiles()
        closeInChatBrowser()
        if (newMode == Mode.ABLITERATED) {
            approvalRegistry.cancelAll()
            fileStore.wipeTemp()
        } else if (leavingAbliterated) {
            // Leaving the mode wipes the incognito session now, not only when the app closes.
            wipeIncognitoSession()
        }
        store.enterMode(newMode)
        if (leavingAbliterated && hadTempFiles && newMode == Mode.NORMAL) {
            store.items().add(UiItem.Agent("Left Abliterated mode. Temporary files made there were deleted."))
        }
        if (store.mode == Mode.ABLITERATED && store.items().isEmpty()) {
            store.items().add(UiItem.Welcome(greeting))
        }
        pendingAttachments = emptyList()
        pendingPrompt = ""
        updateAttachStatus()
        applyMode(animate = true)
        refreshOpenTasks()
        maybeShowWhatsNewCard()
        maybeShowPendingUpdate()
    }

    /** Short confirm before the Abliterated chat is restarted, so a stray tap cannot wipe it. */
    private fun showRestartAbliteratedConfirm() {
        if (!store.isIncognito()) return
        val p = Palettes.ABLITERATED
        val d = resources.displayMetrics.density
        val dialog = Dialog(this)
        dialog.requestWindowFeature(android.view.Window.FEATURE_NO_TITLE)
        val content = LinearLayout(this).apply {
            orientation = LinearLayout.VERTICAL
            background = Ui.sheetBackground(p, d)
            setPadding((24 * d).toInt(), (12 * d).toInt(), (24 * d).toInt(), (24 * d).toInt())
            clipToOutline = true
        }
        val handle = View(this).apply {
            background = Ui.rounded(d, Ui.withAlpha(p.textSecondary, 0.45f), null, 0f, 2f)
        }
        content.addView(handle, LinearLayout.LayoutParams((36 * d).toInt(), (4 * d).toInt()).apply {
            gravity = Gravity.CENTER_HORIZONTAL
            bottomMargin = (20 * d).toInt()
        })
        content.addView(TextView(this).apply {
            text = "Restart Abliterated chat?"
            textSize = 17f
            setTypeface(typeface, Typeface.BOLD)
            setTextColor(p.textPrimary)
        })
        val bodyView = TextView(this).apply {
            text = "This clears this chat and its temporary files. Normal mode is not touched."
            textSize = 15f
            setTextColor(p.textSecondary)
            setLineSpacing(4 * d, 1f)
            setPadding(0, (8 * d).toInt(), 0, (12 * d).toInt())
        }
        val bodyScroll = ScrollView(this).apply {
            isVerticalScrollBarEnabled = true
            isScrollbarFadingEnabled = false
            overScrollMode = View.OVER_SCROLL_IF_CONTENT_SCROLLS
            addView(bodyView, ViewGroup.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.WRAP_CONTENT))
        }
        content.addView(bodyScroll, LinearLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.WRAP_CONTENT))
        val row = LinearLayout(this).apply {
            orientation = LinearLayout.HORIZONTAL
            gravity = Gravity.CENTER_VERTICAL
        }
        val cancel = Button(this).apply {
            text = "Cancel"
            isAllCaps = false
            textSize = 15f
            minHeight = (48 * d).toInt()
            setOnClickListener { dialog.dismiss() }
        }
        Ui.quietButton(cancel, p, d, 14f)
        val restart = Button(this).apply {
            text = "Restart"
            isAllCaps = false
            textSize = 15f
            minHeight = (48 * d).toInt()
            setOnClickListener {
                dialog.dismiss()
                restartAbliteratedChat()
            }
        }
        Ui.dangerButton(restart, p, d, 14f)
        row.addView(cancel, LinearLayout.LayoutParams(0, ViewGroup.LayoutParams.WRAP_CONTENT, 1f))
        row.addView(restart, LinearLayout.LayoutParams(0, ViewGroup.LayoutParams.WRAP_CONTENT, 1f).apply { marginStart = (10 * d).toInt() })
        content.addView(row, LinearLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.WRAP_CONTENT).apply {
            topMargin = (12 * d).toInt()
        })

        dialog.setContentView(content)
        dialog.window?.apply {
            setBackgroundDrawable(ColorDrawable(Color.TRANSPARENT))
            setLayout(ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.WRAP_CONTENT)
            setGravity(Gravity.BOTTOM)
            attributes = attributes.apply {
                dimAmount = 0.55f
                windowAnimations = android.R.style.Animation_Dialog
            }
        }
        dialog.show()
        Ui.constrainCardToScreen(this, content, bodyScroll)
    }

    /** Clears the Abliterated chat and its in-memory context, deletes its temp files and returns to the fresh welcome. */
    private fun restartAbliteratedChat() {
        if (!store.isIncognito()) return
        stoppedByUser = false
        try { activeJob?.cancel() } catch (e: Exception) { }
        activeJob = null
        activeTeam?.shutdown()
        activeTeam = null
        approvalRegistry.cancelAll()
        AskBridge.registry.cancelAll()
        PhoneBridge.halt()
        PhoneBridge.endJob()
        closeInChatBrowser()
        stopSpeaking()
        cancelListening()
        busy = false
        currentStepIndex = -1
        cloudStepIndex = -1
        pendingAttachments = emptyList()
        pendingPrompt = ""
        updateAttachStatus()
        AbliteratedRules.reset(store, fileStore.tempDir, greeting)
        adapter.notifyDataSetChanged()
        refreshSendState()
        refreshOpenTasks()
        scrollToBottom()
    }

    private fun wipeIncognitoSession() {
        PhoneBridge.halt()
        PhoneBridge.endJob()
        activeTeam?.shutdown()
        activeTeam = null
        closeInChatBrowser()
        AskBridge.registry.cancelAll()
        pendingAttachments = emptyList()
        pendingPrompt = ""
        updateAttachStatus()
        AbliteratedRules.destroy(store, fileStore.tempDir)
        db.clearRuns()
        ModePrefs.setAbliterated(this, false)
        setLauncherIcon(Mode.NORMAL)
        currentStepIndex = -1
        if (store.isIncognito()) {
            adapter.notifyDataSetChanged()
            scrollToBottom()
        }
    }

    /** Cross-fades a snapshot of the old colours into the new mode's colours. */
    private fun applyMode(animate: Boolean) {
        refreshApprovalBadge()
        if (!animate || root.width == 0 || root.height == 0) {
            applyModeNow()
            return
        }
        val snapshot = Bitmap.createBitmap(root.width, root.height, Bitmap.Config.ARGB_8888)
        contentView.draw(Canvas(snapshot))
        val overlay = ImageView(this)
        overlay.setImageBitmap(snapshot)
        overlay.scaleType = ImageView.ScaleType.FIT_XY
        root.addView(
            overlay,
            FrameLayout.LayoutParams(FrameLayout.LayoutParams.MATCH_PARENT, FrameLayout.LayoutParams.MATCH_PARENT)
        )
        applyModeNow()
        root.post {
            overlay.animate().alpha(0f).setDuration(Ui.MOTION_BASE).withEndAction {
                root.removeView(overlay)
                snapshot.recycle()
            }.start()
        }
    }

    private fun applyModeNow() {
        ModePrefs.setAbliterated(this, store.mode == Mode.ABLITERATED)
        if (recording && store.isIncognito()) {
            recording = false
            taughtDraft.clear()
            pendingRecordCall = null
        }
        val p = Palettes.forMode(store.mode)
        val d = resources.displayMetrics.density

        root.background = Ui.screenBackground(p)
        window.statusBarColor = Color.TRANSPARENT
        window.navigationBarColor = Color.TRANSPARENT
        setLauncherIcon(store.mode)

        titleText.setTextColor(p.textPrimary)
        botAvatarText.setTextColor(0xFFFFFFFF.toInt())
        botAvatarText.gravity = Gravity.CENTER
        updateBotTitle()

        modePill.text = p.pillText
        modePill.background = Ui.gradient(d, p.accentTop, p.accentBottom, null, 0f, 8f)
        modePill.setTextColor(p.accentText)

        // The top bar holds the Abliterated restart icon in place of the old Incognito badge.
        incognitoBadge.visibility = View.GONE
        incognitoBadge.background = Ui.rounded(d, p.badgeFill, p.cardStroke, 1f, 8f)
        incognitoBadge.setTextColor(p.textPrimary)

        abliteratedResetButton.visibility = if (store.isIncognito()) View.VISIBLE else View.GONE
        Ui.iconButton(abliteratedResetButton, p, d)
        Ui.iconButton(settingsButton, p, d)
        Ui.iconButton(paletteButton, p, d)
        Ui.iconButton(scheduledButton, p, d)
        Ui.iconButton(filesButton, p, d)

        modeSwitch.background = Ui.rounded(d, p.trackFill, p.inputBarStroke, 1f, 14f)
        Ui.segmentButton(normalButton, store.mode == Mode.NORMAL, p, d)
        Ui.segmentButton(abliteratedButton, store.mode == Mode.ABLITERATED, p, d)

        divider.setBackgroundColor(p.divider)

        updateCard.background = Ui.cardBackground(d, p.cardTop, p.cardBottom, p.cardStroke, 18f)
        updateTitle.setTextColor(p.textPrimary)
        updateStatus.setTextColor(p.textSecondary)
        Ui.primaryButton(updateButton, p, d, 12f)
        Ui.quietButton(updateSkipButton, p, d, 12f)
        whatsNewCard.background = Ui.cardBackground(d, p.cardTop, p.cardBottom, p.cardStroke, 18f)
        whatsNewTitle.setTextColor(p.textPrimary)
        whatsNewBody.setTextColor(p.textSecondary)
        Ui.quietButton(whatsNewClose, p, d, 12f)
        Ui.quietButton(whatsNewRelease, p, d, 12f)
        if (store.isIncognito()) {
            updateCard.visibility = View.GONE
            whatsNewCard.visibility = View.GONE
        }

        openTaskText.setTextColor(p.textSecondary)
        Ui.quietButton(openTaskContinue, p, d, 10f)

        // Notice line: plain warning when the build has no key, incognito reminder in abliterated mode.
        when {
            store.mode == Mode.NORMAL && !BuiltInKeys.hasAny() -> {
                noticeText.text =
                    "No built-in model key in this build. Normal mode cannot answer. Rebuild with the repo secrets set, or set a custom endpoint in Settings."
                noticeText.setTextColor(p.errorText)
                noticeText.visibility = View.VISIBLE
            }
            store.isIncognito() -> {
                noticeText.text = incognitoNotice
                noticeText.setTextColor(p.textSecondary)
                noticeText.visibility = View.VISIBLE
            }
            else -> {
                noticeText.visibility = View.GONE
            }
        }

        Ui.iconButton(attachButton, p, d, p.textSecondary)
        attachStatus.setTextColor(p.textSecondary)
        styleTaughtButtons(p, d)
        styleVoiceControls(p, d)

        inputBar.background = terminalInputBackground(p, d, input.hasFocus())
        Ui.elevate(inputBar, d, 3f, p.glow)
        jumpLatestButton?.let { Ui.quietButton(it, p, d, 18f); it.setTextColor(p.textPrimary) }
        inputPrompt.setTextColor(p.successText)
        input.setBackgroundColor(Color.TRANSPARENT)
        input.setTextColor(p.inputText)
        input.setHintTextColor(p.inputHint)
        input.hint = if (store.isIncognito()) "incognito: message" else "type a message"
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) {
            input.textCursorDrawable = Ui.blockCursor(d, p.inputText)
        }

        refreshSendState()

        adapter.setPalette(p)
        adapter.bind(store.items())
        scrollToBottom()
    }

    private fun styleVoiceControls(p: Palette, d: Float) {
        val voiceOn = VoicePrefs.speakerEnabled(this)
        Ui.iconButton(speakerButton, p, d, if (voiceOn) p.accentTop else p.textSecondary)
        Ui.iconButton(micButton, p, d, p.textSecondary)
        if (listening) Ui.filledIconButton(micButton, p, d, p.accentTop, p.accentBottom, p.accentText)
        voiceStatus.setTextColor(if (voiceStatusError) p.errorText else p.textSecondary)
        stopButton.background = Ui.rounded(d, 0xFFD91E1E.toInt(), null, 0f, 18f)
        stopButton.setTextColor(0xFFFFFFFF.toInt())
        Ui.glow(stopButton, p.glow)
    }

    private fun terminalInputBackground(p: Palette, d: Float, focused: Boolean) =
        Ui.gradient(d, p.inputBarFill, p.inputFill, if (focused) p.accentTop else p.inputBarStroke, 1f, 24f)

    private fun refreshSendState() {
        val p = Palettes.forMode(store.mode)
        val d = resources.displayMetrics.density
        sendButton.isEnabled = !busy
        sendButton.alpha = if (busy) 0.55f else 1f
        Ui.terminalSendButton(sendButton, p, d, !busy)
    }

    private fun updateAttachStatus() {
        val list = pendingAttachments.filter { !it.hidden }
        if (list.isEmpty()) {
            attachStatus.visibility = View.GONE
            attachStatus.text = ""
        } else {
            attachStatus.text = "Attached: ${list.joinToString(", ") { "${it.name} (${MediaRules.sizeLabel(it.bytes)})" }} (tap to remove)\n" + AttachmentRules.limitsLine()
            attachStatus.visibility = View.VISIBLE
        }
    }

    private fun refreshOpenTasks() {
        val open = memory.openTasks()
        if (store.isIncognito() || open.isEmpty()) {
            openTaskBar.visibility = View.GONE
            return
        }
        val preview = open.joinToString(", ") { it.text.replace(Regex("\\s+"), " ").take(40) }
        openTaskText.text = if (open.size == 1) {
            "1 task still open: $preview"
        } else {
            "${open.size} tasks still open: $preview"
        }
        openTaskBar.visibility = View.VISIBLE
    }

    private val openMimeTypes = arrayOf(
        "image/*", "application/pdf", "text/*", "application/json", "application/x-yaml", "application/octet-stream",
        "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
        "application/vnd.openxmlformats-officedocument.presentationml.presentation",
        "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
        "application/msword", "audio/*", "video/*"
    )

    private suspend fun pickAttachments(): AttachmentPack? {
        if (pickResult != null) return null
        val deferred = CompletableDeferred<AttachmentPack?>()
        pickResult = deferred
        attachLauncher.launch(openMimeTypes)
        val result = withTimeoutOrNull(120_000) { deferred.await() }
        if (pickResult === deferred) pickResult = null
        if (result?.note != null && !store.isIncognito()) {
            store.items().add(UiItem.Agent(result.note))
            notifyAndScroll()
        }
        return result
    }

    /** Attach button: camera, gallery or files, with the phone limits shown plainly. */
    private suspend fun pickWithChooser(): AttachmentPack? {
        if (pickResult != null) return null
        val deferred = CompletableDeferred<AttachmentPack?>()
        pickResult = deferred
        var picked = false
        val box = android.widget.LinearLayout(this).apply {
            orientation = android.widget.LinearLayout.VERTICAL
            setPadding(dp(20), dp(4), dp(20), dp(4))
        }
        val limits = android.widget.TextView(this).apply {
            text = AttachmentRules.limitsLine()
            textSize = 14f
            setPadding(0, 0, 0, dp(10))
        }
        box.addView(limits)
        lateinit var dialog: AlertDialog
        fun addChoice(label: String, action: () -> Unit) {
            val b = android.widget.Button(this).apply {
                text = label
                isAllCaps = false
                setOnClickListener { dialog.dismiss(); action() }
            }
            box.addView(b)
        }
        addChoice("Take a photo") { launchCamera() }
        addChoice("Choose from gallery") { galleryLauncher.launch("image/*") }
        addChoice("Choose a file") { attachLauncher.launch(openMimeTypes) }
        dialog = AlertDialog.Builder(this)
            .setTitle("Attach a file")
            .setView(box)
            .setNegativeButton("Cancel") { _, _ -> completePick(null) }
            .setOnCancelListener { completePick(null) }
            .create()
        styleAlert(dialog)
        picked = true
        dialog.show()
        if (!picked) { completePick(null); return null }
        val result = withTimeoutOrNull(120_000) { deferred.await() }
        if (pickResult === deferred) pickResult = null
        runCatching { if (dialog.isShowing) dialog.dismiss() }
        if (result?.note != null && !store.isIncognito()) {
            store.items().add(UiItem.Agent(result.note))
            notifyAndScroll()
        }
        return result
    }

    private fun launchCamera() {
        try {
            val dir = File(cacheDir, "camera").apply { mkdirs() }
            val file = File(dir, "photo_${System.currentTimeMillis()}.jpg")
            cameraFile = file
            val uri = FileProvider.getUriForFile(this, "${packageName}.files", file)
            cameraLauncher.launch(uri)
        } catch (e: Exception) {
            cameraFile = null
            completePick(AttachmentPack(error = "No camera app is available on this phone."))
        }
    }

    private fun readCapFor(name: String, mime: String): Pair<Long, AttachmentKind> {
        val ext = name.substringAfterLast('.', "").lowercase()
        val k = when {
            ext in setOf("xlsx", "pptx", "csv", "tsv", "json", "yaml", "yml") -> AttachmentKind.TEXT
            ext == "docx" -> AttachmentKind.DOC
            ext == "html" || ext == "htm" -> AttachmentKind.TEXT
            else -> AttachmentRules.kind(mime, name)
        }
        val cap = when (k) {
            AttachmentKind.IMAGE -> AttachmentRules.MAX_IMAGE_BYTES
            AttachmentKind.PDF, AttachmentKind.DOC, AttachmentKind.TEXT -> AttachmentRules.MAX_DOC_BYTES
            else -> AttachmentRules.MAX_OTHER_BYTES
        }
        return cap to k
    }

    /** Reads a shared or picked file: image, PDF, document, text, audio or video card. Plain errors for the rest. */
    private fun readAttachmentPack(uri: Uri, mimeHint: String? = null, presetSavedName: String? = null): AttachmentPack {
        return try {
            var name = "shared file"
            contentResolver.query(uri, arrayOf(OpenableColumns.DISPLAY_NAME), null, null, null)?.use { c ->
                if (c.moveToFirst()) name = c.getString(0)?.takeIf { it.isNotBlank() } ?: name
            }
            val mime = contentResolver.getType(uri) ?: mimeHint ?: FileStore.mimeFor(name)
            val (cap, k) = readCapFor(name, mime)
            val input = contentResolver.openInputStream(uri) ?: return AttachmentPack(error = "I could not open $name.")
            val bytes = input.use { stream ->
                val out = ByteArrayOutputStream()
                val buf = ByteArray(8192)
                var total = 0L
                while (true) {
                    val n = stream.read(buf)
                    if (n < 0) break
                    total += n
                    if (total > cap) return AttachmentPack(error = AttachmentRules.tooLargeFor(k, total) ?: AttachmentRules.tooLargeMessage())
                    out.write(buf, 0, n)
                }
                out.toByteArray()
            }
            if (bytes.isEmpty()) return AttachmentPack(error = "That file is empty.")
            val savedName = presetSavedName ?: run {
                val saved = fileStore.saveSharedBytes(name, bytes)
                if (!saved.ok || saved.file == null) return AttachmentPack(error = saved.message.removePrefix("Error: "))
                saved.file.name
            }
            readAttachmentBytes(bytes, name, mime, savedName)
        } catch (e: SecurityException) {
            AttachmentPack(error = "I could not open that file: Android did not give access to it.")
        } catch (e: OutOfMemoryError) {
            AttachmentPack(error = AttachmentRules.tooLargeMessage())
        } catch (e: Exception) {
            AttachmentPack(error = "I could not read that file: ${e.message ?: "unknown error"}")
        }
    }

    /** Builds the card and model attachment from real bytes already saved in Rook's folder. */
    private fun readAttachmentBytes(bytes: ByteArray, name: String, mime: String, savedName: String): AttachmentPack {
        val ext = name.substringAfterLast('.', "").lowercase()
        val baseKind = readCapFor(name, mime).second
        AttachmentRules.tooLargeFor(baseKind, bytes.size.toLong())?.let { return AttachmentPack(error = it) }
        if (baseKind == AttachmentKind.AUDIO || MediaRules.isAudio(name, mime)) {
            val line = AttachmentRules.audioLine()
            return AttachmentPack(
                listOf(Attachment(name, mime, bytes = bytes.size.toLong(), kind = AttachmentKind.AUDIO, savedName = savedName, noModel = true, directLine = line)),
                AttachmentKind.AUDIO, ""
            )
        }
        if (baseKind == AttachmentKind.VIDEO || MediaRules.isVideo(name, mime)) {
            val line = AttachmentRules.videoLine()
            return AttachmentPack(
                listOf(Attachment(name, mime, bytes = bytes.size.toLong(), kind = AttachmentKind.VIDEO, savedName = savedName, noModel = true, directLine = line)),
                AttachmentKind.VIDEO, ""
            )
        }
        if (ext in setOf("xlsx", "pptx", "csv", "tsv", "json", "yaml", "yml")) return readDataBytes(bytes, name, ext, savedName)
        if (ext == "docx") return readDocxBytes(bytes, name, savedName)
        if (ext == "html" || ext == "htm") {
            val raw = String(bytes, 0, minOf(bytes.size, AttachmentRules.MAX_TEXT_BYTES), Charsets.UTF_8)
            val text = stripHtml(raw).take(AttachmentRules.MAX_TEXT_CHARS)
            if (text.isBlank()) return AttachmentPack(error = "That file is empty.")
            return AttachmentPack(
                listOf(Attachment(name, "text/plain", text = text, bytes = bytes.size.toLong(), kind = AttachmentKind.TEXT, savedName = savedName)),
                AttachmentKind.TEXT, AttachmentRules.defaultPrompt(AttachmentKind.TEXT)
            )
        }
        return when (AttachmentRules.kind(mime, name)) {
            AttachmentKind.IMAGE -> readImageBytes(bytes, name, mime, savedName)
            AttachmentKind.PDF -> readPdfBytes(bytes, name, savedName)
            AttachmentKind.TEXT -> {
                val text = String(bytes, 0, minOf(bytes.size, AttachmentRules.MAX_TEXT_BYTES), Charsets.UTF_8).take(AttachmentRules.MAX_TEXT_CHARS)
                if (text.isBlank()) return AttachmentPack(error = "That file is empty.")
                AttachmentPack(
                    listOf(Attachment(name, "text/plain", text = text, bytes = bytes.size.toLong(), kind = AttachmentKind.TEXT, savedName = savedName)),
                    AttachmentKind.TEXT, AttachmentRules.defaultPrompt(AttachmentKind.TEXT)
                )
            }
            AttachmentKind.DOC -> readDocxBytes(bytes, name, savedName)
            else -> {
                val line = AttachmentRules.otherLine()
                AttachmentPack(
                    listOf(Attachment(name, mime, bytes = bytes.size.toLong(), kind = AttachmentKind.OTHER, savedName = savedName, noModel = true, directLine = line)),
                    AttachmentKind.OTHER, ""
                )
            }
        }
    }

    private fun stripHtml(raw: String): String = raw
        .replace(Regex("(?is)<script[\\s\\S]*?</script>"), " ")
        .replace(Regex("(?is)<style[\\s\\S]*?</style>"), " ")
        .replace(Regex("(?i)</(p|div|li|h[1-6]|tr|br)>"), "\n")
        .replace(Regex("(?s)<[^>]+>"), " ")
        .replace("&nbsp;", " ").replace("&amp;", "&").replace("&lt;", "<").replace("&gt;", ">").replace("&quot;", "\"").replace("&#39;", "'")
        .replace(Regex("[ \\t]+"), " ").replace(Regex("\\n\\s*\\n+"), "\n\n").trim()

    private fun readDocxBytes(bytes: ByteArray, name: String, savedName: String): AttachmentPack {
        return try {
            var xml = ""
            ZipInputStream(BufferedInputStream(ByteArrayInputStream(bytes))).use { zip ->
                while (true) {
                    val entry = zip.nextEntry ?: break
                    if (entry.name == "word/document.xml") {
                        xml = zip.readBytes().toString(Charsets.UTF_8)
                        break
                    }
                }
            }
            if (xml.isBlank()) return AttachmentPack(error = "I could not read that Word file.")
            val text = xml
                .replace(Regex("(?i)</w:p>"), "\n")
                .replace(Regex("(?i)<w:tab[^>]*/>"), "\t")
                .replace(Regex("(?s)<[^>]+>"), "")
                .replace("&amp;", "&").replace("&lt;", "<").replace("&gt;", ">").replace("&quot;", "\"").replace("&apos;", "'")
                .replace(Regex("\\n{3,}"), "\n\n").trim().take(AttachmentRules.MAX_TEXT_CHARS)
            if (text.isBlank()) return AttachmentPack(error = "That Word file has no readable text.")
            AttachmentPack(
                listOf(Attachment(name, "text/plain", text = text, bytes = bytes.size.toLong(), kind = AttachmentKind.DOC, savedName = savedName)),
                AttachmentKind.DOC, AttachmentRules.defaultPrompt(AttachmentKind.DOC)
            )
        } catch (e: Exception) {
            AttachmentPack(error = "I could not read that Word file.")
        }
    }

    /** Reads XLSX, PPTX, CSV, JSON and YAML into plain text for the model, with a short summary line. */
    private fun readDataBytes(bytes: ByteArray, name: String, ext: String, savedName: String): AttachmentPack {
        return try {
            val raw = String(bytes, Charsets.UTF_8)
            val parsed: ParsedMedia = when (ext) {
                "xlsx" -> DataReaders.xlsx(bytes)
                "pptx" -> DataReaders.pptx(bytes)
                "csv", "tsv" -> DataReaders.csv(name, if (ext == "tsv") raw.replace("\t", ",") else raw)
                "json" -> DataReaders.json(raw) ?: return AttachmentPack(error = "$name is not valid JSON. Check the commas and brackets.")
                else -> DataReaders.yaml(raw)
            }
            val text = (parsed.summary + "\n\n" + parsed.text).take(12000)
            val prompt = when (ext) {
                "xlsx", "csv", "tsv" -> "Read this spreadsheet and tell me what it shows."
                "pptx" -> "Read this presentation and summarize it."
                "json" -> "Read this JSON data and tell me what it contains."
                else -> "Read this YAML data and tell me what it contains."
            }
            AttachmentPack(
                listOf(Attachment(name, "text/plain", text = text, bytes = bytes.size.toLong(), kind = AttachmentKind.TEXT, savedName = savedName)),
                AttachmentKind.TEXT, prompt, note = parsed.summary
            )
        } catch (e: Exception) {
            AttachmentPack(error = "I could not read $name: ${e.message ?: "unknown error"}")
        }
    }

    private fun readImageBytes(raw: ByteArray, name: String, mime: String, savedName: String): AttachmentPack {
        if (AttachmentRules.tooLargeFor(AttachmentKind.IMAGE, raw.size.toLong()) != null) return AttachmentPack(error = AttachmentRules.tooLargeMessage())
        val bounds = BitmapFactory.Options().apply { inJustDecodeBounds = true }
        BitmapFactory.decodeByteArray(raw, 0, raw.size, bounds)
        if (bounds.outWidth <= 0 || bounds.outHeight <= 0) return AttachmentPack(error = "I could not read that image.")
        val origW = bounds.outWidth
        val origH = bounds.outHeight
        val opts = BitmapFactory.Options().apply { inSampleSize = AttachmentRules.sampleSize(origW, origH) }
        val bmp = BitmapFactory.decodeByteArray(raw, 0, raw.size, opts) ?: return AttachmentPack(error = "I could not read that image.")
        val (w, h) = AttachmentRules.fit(bmp.width, bmp.height)
        val scaled = if (bmp.width != w || bmp.height != h) Bitmap.createScaledBitmap(bmp, w, h, true) else bmp
        val out = ByteArrayOutputStream()
        scaled.compress(Bitmap.CompressFormat.JPEG, 80, out)
        if (scaled !== bmp) scaled.recycle()
        bmp.recycle()
        val note = if (origW > AttachmentRules.MAX_IMAGE_SIDE || origH > AttachmentRules.MAX_IMAGE_SIDE) AttachmentRules.resizeNote(origW, origH, w, h) else ""
        val att = Attachment(
            name, "image/jpeg", base64 = Base64.encodeToString(out.toByteArray(), Base64.NO_WRAP),
            bytes = raw.size.toLong(), kind = AttachmentKind.IMAGE, savedName = savedName, resizeNote = note
        )
        return AttachmentPack(listOf(att), AttachmentKind.IMAGE, AttachmentRules.defaultPrompt(AttachmentKind.IMAGE), resizeNote = note.ifBlank { null })
    }

    private fun readPdfBytes(bytes: ByteArray, name: String, savedName: String): AttachmentPack {
        val parsed = try { PdfText.extract(bytes) } catch (e: Exception) { PdfText.Result(0, emptyList()) }
        val readNums = parsed.pages.mapIndexedNotNull { i, t -> if (t.isNotBlank()) i + 1 else null }
        val total = maxOf(parsed.pageCount, readNums.maxOrNull() ?: 0)
        if (total <= 0) return AttachmentPack(error = "I could not read that PDF. It may be damaged or password protected.")
        val unread = (1..total).filter { it !in readNums }
        if (readNums.isNotEmpty()) {
            val text = readNums.joinToString("\n\n") { n -> "Page $n:\n" + parsed.pages.getOrNull(n - 1).orEmpty().trim() }.take(AttachmentRules.MAX_TEXT_CHARS)
            val att = Attachment(
                name, "text/plain", text = text, bytes = bytes.size.toLong(), kind = AttachmentKind.PDF, savedName = savedName,
                pageCount = total, readPages = readNums.size, unreadablePages = unread, scanned = false
            )
            return AttachmentPack(listOf(att), AttachmentKind.PDF, AttachmentRules.defaultPrompt(AttachmentKind.PDF))
        }
        // Scanned PDF: render the first pages to pictures for a vision model; never invent text.
        val pages = ArrayList<Attachment>()
        val file = fileStore.find(savedName)
        if (file != null) {
            try {
                val pfd = ParcelFileDescriptor.open(file, ParcelFileDescriptor.MODE_READ_ONLY)
                try {
                    PdfRenderer(pfd).use { renderer ->
                        val count = minOf(renderer.pageCount, AttachmentRules.MAX_PDF_PAGES)
                        for (i in 0 until count) {
                            renderer.openPage(i).use { page ->
                                val scale = minOf(
                                    AttachmentRules.MAX_IMAGE_SIDE.toFloat() / page.width,
                                    AttachmentRules.MAX_IMAGE_SIDE.toFloat() / page.height
                                ).coerceAtLeast(0.5f)
                                val w = (page.width * scale).toInt().coerceAtLeast(1)
                                val h = (page.height * scale).toInt().coerceAtLeast(1)
                                val bmp = Bitmap.createBitmap(w, h, Bitmap.Config.ARGB_8888)
                                bmp.eraseColor(Color.WHITE)
                                page.render(bmp, null, Matrix().apply { setScale(scale, scale) }, PdfRenderer.Page.RENDER_MODE_FOR_DISPLAY)
                                val out = ByteArrayOutputStream()
                                bmp.compress(Bitmap.CompressFormat.JPEG, 78, out)
                                bmp.recycle()
                                val b64 = Base64.encodeToString(out.toByteArray(), Base64.NO_WRAP)
                                pages.add(
                                    Attachment(
                                        if (i == 0) name else "$name page ${i + 1}", "image/jpeg", base64 = b64,
                                        bytes = bytes.size.toLong(), kind = AttachmentKind.PDF, savedName = if (i == 0) savedName else "",
                                        hidden = i > 0, pageCount = total, readPages = 0, unreadablePages = (1..total).toList(), scanned = true
                                    )
                                )
                            }
                        }
                    }
                } finally { runCatching { pfd.close() } }
            } catch (e: Exception) { /* fall through with no page pictures */ }
        }
        if (pages.isEmpty()) {
            val line = AttachmentRules.pdfSummary(total, emptyList(), (1..total).toList(), true, false) + " i saved the file in this bot's Library so you can open it later."
            return AttachmentPack(
                listOf(Attachment(name, "application/pdf", bytes = bytes.size.toLong(), kind = AttachmentKind.PDF, savedName = savedName, noModel = true, directLine = line, pageCount = total, scanned = true, unreadablePages = (1..total).toList())),
                AttachmentKind.PDF, ""
            )
        }
        return AttachmentPack(pages, AttachmentKind.PDF, AttachmentRules.defaultPrompt(AttachmentKind.PDF))
    }

    /** Switches this bot to a vision model and retries the last attachment turn once. */
    private fun onVisionSwitchTapped(key: String) {
        val bot = activeBot
        try {
            db.updateBot(bot.id, bot.name, bot.job, bot.color, bot.notify, model = key)
            SyncHooks.saved()
        } catch (e: Exception) { }
        activeBot = db.bot(bot.id) ?: bot.copy(model = key)
        syncActiveBot()
        val pending = lastAttachmentSend
        if (pending != null && !busy) {
            store.items().removeAll { it is UiItem.Agent && it.visionOfferKey.isNotBlank() }
            adapter.notifyDataSetChanged()
            sendInternal(pending.first, pending.second, pending.third)
        } else {
            notifyAndScroll()
        }
    }

    private fun handleIntent(intent: Intent?) {
        if (intent == null) return
        // Piece 87: a Run button on the routine screen asks this chat to replay one routine.
        if (intent.hasExtra("taught_routine_id")) {
            val rid = intent.getLongExtra("taught_routine_id", -1L)
            val rawInputs = intent.getStringExtra("taught_routine_inputs") ?: "{}"
            intent.removeExtra("taught_routine_id")
            intent.removeExtra("taught_routine_inputs")
            if (rid > 0L && store.mode == Mode.NORMAL && !store.isIncognito() && !busy) {
                val routine = db.taughtRoutine(rid)
                if (routine != null && routine.botId == activeBot.id && routine.channelId == activeChannelId) {
                    val inputs = LinkedHashMap<String, String>()
                    try {
                        val o = JSONObject(rawInputs)
                        val keys = o.keys()
                        while (keys.hasNext()) { val k = keys.next(); inputs[k] = o.optString(k, "") }
                    } catch (e: Exception) { }
                    mainHandler.post { sendInternal(inputText = routine.name, attachments = emptyList(), defaultPrompt = "", replayRoutineId = rid, replayInputs = inputs) }
                }
            }
            return
        }
        // Piece 82 proof builds only: open the machine list directly from adb.
        if (intent.getBooleanExtra("proof_machines", false) && BuildConfig.MOCK_BASE_URL.isNotBlank()) {
            startActivity(Intent(this, MachinesActivity::class.java).putExtra("mode", store.mode.name))
            return
        }
        // Piece 80 proof builds only: open one bot's settings screen directly from adb.
        if (intent.getBooleanExtra("proof_bot_settings", false) && BuildConfig.MOCK_BASE_URL.isNotBlank()) {
            val proofBot = intent.getLongExtra("bot_id", -1L)
            if (proofBot > 0) {
                startActivity(Intent(this, BotSettingsActivity::class.java).putExtra("mode", store.mode.name).putExtra("bot_id", proofBot))
            }
            return
        }
        when (intent.action) {
            "com.corbin.pocketagent.OPEN_TASKS" -> {
                startActivity(Intent(this, TasksActivity::class.java).putExtra("mode", store.mode.name))
            }
            "com.corbin.pocketagent.OPEN_TOOLS" -> {
                startActivity(Intent(this, ToolsActivity::class.java).putExtra("mode", store.mode.name))
            }
            "com.corbin.pocketagent.OPEN_BOT" -> {
                val id = intent.getLongExtra("bot_id", -1L)
                if (id > 0 && !store.isIncognito() && !busy) {
                    BotPrefs.setActive(this, id)
                    syncActiveBot()
                    applyMode(animate = false)
                }
            }
            "com.corbin.pocketagent.OPEN_BOTS" -> openBots()
            Intent.ACTION_SEND, Intent.ACTION_SEND_MULTIPLE -> handleShareIntent(intent)
            Notifier.ACTION_OPEN_RESULT -> {
                val id = intent.getLongExtra(Notifier.EXTRA_RESULT_ID, -1L)
                val botId = intent.getLongExtra("bot_id", BotRules.ROOK_ID)
                if (botId > 0 && !store.isIncognito() && !busy) {
                    BotPrefs.setActive(this, botId)
                    syncActiveBot()
                    applyMode(animate = false)
                }
                if (id > 0) {
                    openResultId = id
                    lifecycleScope.launch { deliverPendingResults(id) }
                }
            }
            Notifier.ACTION_OPEN_RUN -> {
                val id = intent.getLongExtra(Notifier.EXTRA_RUN_ID, -1L)
                val botId = intent.getLongExtra("bot_id", -1L)
                if (botId > 0 && !store.isIncognito() && !busy) {
                    BotPrefs.setActive(this, botId)
                    syncActiveBot()
                    applyMode(animate = false)
                }
                refreshBackgroundRuns()
                if (id > 0) {
                    val needle = db.run(id)?.result.orEmpty()
                    val idx = store.items().indexOfFirst { it is UiItem.Agent && (it as UiItem.Agent).retryRunId == id || (needle.isNotBlank() && it is UiItem.Agent && it.text.contains(RunQueueRules.oneLine(needle, 40))) }
                    if (idx >= 0) chatList.post { (chatList.layoutManager as? LinearLayoutManager)?.scrollToPositionWithOffset(idx, 0) }
                }
            }
            Notifier.ACTION_OPEN_TIMER -> {
                val msg = intent.getStringExtra(Notifier.EXTRA_TIMER_TEXT).orEmpty().trim()
                if (msg.isNotEmpty() && store.mode == Mode.NORMAL && !store.isIncognito() && !busy) {
                    input.setText(msg)
                    input.setSelection(msg.length)
                    refreshSendState()
                }
            }
        }
    }

    private class SharedRead(val bytes: ByteArray?, val error: String?)

    private fun sharedDisplayName(uri: Uri): String {
        var name = ""
        try {
            contentResolver.query(uri, arrayOf(OpenableColumns.DISPLAY_NAME), null, null, null)?.use { c ->
                if (c.moveToFirst()) {
                    val i = c.getColumnIndex(OpenableColumns.DISPLAY_NAME)
                    if (i >= 0) name = c.getString(i)?.takeIf { it.isNotBlank() }.orEmpty()
                }
            }
        } catch (e: Exception) {
        }
        return name.ifBlank { uri.lastPathSegment?.substringAfterLast('/')?.takeIf { it.isNotBlank() } ?: "shared file" }
    }

    private fun sharedUris(intent: Intent): List<Uri> {
        val out = ArrayList<Uri>()
        if (intent.action == Intent.ACTION_SEND_MULTIPLE) {
            val list: List<Uri>? = if (Build.VERSION.SDK_INT >= 33) {
                intent.getParcelableArrayListExtra(Intent.EXTRA_STREAM, Uri::class.java)
            } else {
                @Suppress("DEPRECATION")
                intent.getParcelableArrayListExtra(Intent.EXTRA_STREAM)
            }
            if (list != null) out.addAll(list)
        } else {
            val one: Uri? = if (Build.VERSION.SDK_INT >= 33) {
                intent.getParcelableExtra(Intent.EXTRA_STREAM, Uri::class.java)
            } else {
                @Suppress("DEPRECATION")
                intent.getParcelableExtra(Intent.EXTRA_STREAM)
            }
            if (one != null) out.add(one)
        }
        if (out.isEmpty()) {
            val clip = intent.clipData
            if (clip != null) {
                for (i in 0 until clip.itemCount) clip.getItemAt(i).uri?.let { out.add(it) }
            }
        }
        return out
    }

    private fun readSharedBytes(uri: Uri): SharedRead {
        return try {
            val input = contentResolver.openInputStream(uri) ?: return SharedRead(null, "it could not be opened.")
            input.use { stream ->
                val out = ByteArrayOutputStream()
                val buf = ByteArray(8192)
                var total = 0L
                while (true) {
                    val n = stream.read(buf)
                    if (n < 0) break
                    total += n
                    if (total > FileViewerRules.MAX_SHARED_BYTES) return SharedRead(null, "it is too large (over 25 MB).")
                    out.write(buf, 0, n)
                }
                return SharedRead(out.toByteArray(), null)
            }
        } catch (e: SecurityException) {
            SharedRead(null, "Android did not give access to it.")
        } catch (e: OutOfMemoryError) {
            SharedRead(null, "it is too large (over 25 MB).")
        } catch (e: Exception) {
            SharedRead(null, e.message ?: "it could not be read.")
        }
    }

    private fun handleShareIntent(intent: Intent) {
        val uris = sharedUris(intent)
        val sharedText = intent.getCharSequenceExtra(Intent.EXTRA_TEXT)?.toString()?.trim().orEmpty()
        if (uris.isNotEmpty()) {
            lifecycleScope.launch {
                val incognito = store.mode == Mode.ABLITERATED
                val names = ArrayList<String>()
                val errors = ArrayList<String>()
                val atts = ArrayList<Attachment>()
                var prompt = ""
                for (uri in uris) {
                    val name = sharedDisplayName(uri)
                    val read = withTimeoutOrNull(20_000L) {
                        runInterruptible(Dispatchers.IO) { readSharedBytes(uri) }
                    } ?: SharedRead(null, "it took too long to read (over 20 seconds).")
                    if (read.error != null) {
                        errors.add(FileViewerRules.shareErrorLine(name, read.error))
                        continue
                    }
                    val saved = withContext(Dispatchers.IO) { fileStore.saveSharedBytes(name, read.bytes ?: ByteArray(0)) }
                    if (!saved.ok || saved.file == null) {
                        errors.add(FileViewerRules.shareErrorLine(name, saved.message.removePrefix("Error: ")))
                        continue
                    }
                    names.add(saved.file.name)
                    val pack = withContext(Dispatchers.IO) { readAttachmentPack(uri, intent.type, saved.file.name) }
                    if (pack.attachments.isNotEmpty()) {
                        atts.addAll(pack.attachments)
                        if (prompt.isBlank()) prompt = pack.prompt
                    }
                }
                if (names.isNotEmpty()) {
                    val line = FileViewerRules.savedLine(names, incognito)
                    store.history().add(ChatMessage("assistant", line))
                    store.items().add(UiItem.Agent(line))
                    if (!incognito) {
                        try { memory.saveMessage("assistant", line); SyncHooks.saved() } catch (e: Exception) { }
                    }
                    if (atts.isNotEmpty()) {
                        pendingAttachments = atts
                        pendingPrompt = prompt
                        updateAttachStatus()
                    }
                }
                for (e in errors) store.items().add(UiItem.Agent(e, true))
                notifyAndScroll()
                if (sharedText.isNotBlank() && atts.isNotEmpty() && !busy) {
                    sendInternal(
                        inputText = sharedText,
                        attachments = atts,
                        defaultPrompt = prompt,
                        shownOverride = sharedText
                    )
                }
            }
        } else if (sharedText.isNotBlank()) {
            val url = Regex("https?://\\S+").find(sharedText)?.value
            val attachment = Attachment("shared link", "text/plain", text = sharedText.take(4000))
            val prompt = if (url != null) "Read this link and tell me what it says." else "Read this and tell me what it says."
            sendInternal(
                inputText = sharedText,
                attachments = listOf(attachment),
                defaultPrompt = prompt,
                extraPrompt = prompt,
                shownOverride = sharedText
            )
        }
    }

    /** Piece 64: a small plain banner in chat shows any active timer counting down. */
    private fun updateAlarmBanner() {
        val b = alarmBanner ?: return
        try {
            if (store.mode == Mode.ABLITERATED || store.isIncognito() || !::alarmEngine.isInitialized) { b.visibility = View.GONE; return }
            val now = System.currentTimeMillis()
            val timers = alarmEngine.alarms().filter { it.type == "timer" && it.enabled }
            if (timers.isEmpty()) { b.visibility = View.GONE; return }
            val lines = timers.sortedBy { if (it.snoozeUntil > 0) it.snoozeUntil else it.nextFireAt }.map { a ->
                val due = if (a.snoozeUntil > 0) a.snoozeUntil else a.nextFireAt
                val left = if (due > now) "${AlarmRules.remainingText(due - now)} left" else "ringing now"
                "timer · ${a.label}: $left"
            }
            b.text = lines.joinToString("\n")
            b.visibility = View.VISIBLE
        } catch (e: Exception) { b.visibility = View.GONE }
    }

    private fun deliverPendingRoutineRuns() {
        if (store.isIncognito() || store.mode != Mode.NORMAL) return
        val runs = db.unshownRoutineRuns().filter { it.botId == activeBot.id }
        if (runs.isEmpty()) return
        var added = false
        for (run in runs) {
            db.markRoutineRunShown(run.id)
            if (run.triggerNote.isNotBlank()) {
                store.history().add(ChatMessage("assistant", run.triggerNote))
                store.items().add(UiItem.Agent(run.triggerNote))
                added = true
            }
            val full = db.recentMessagesForBot(activeBot.id, 12).lastOrNull { it.role == "assistant" && it.content.startsWith("Routine \"${run.routineName}\"") }?.content
                ?: ("Routine \"${run.routineName}\"\n\n${run.result}")
            val late = if (run.late) "\n\n(late: finished at ${RoutineRules.formatRunTime(run.ranAt)})" else ""
            store.history().add(ChatMessage("assistant", full + late))
            store.items().add(UiItem.Agent(full + late))
            added = true
        }
        if (added) {
            adapter.notifyDataSetChanged()
            scrollToBottom()
        }
    }

    /** At most one suggestion a day, only in Normal mode. Rook never adds or changes a routine itself. */
    private fun maybeSuggest() {
        if (store.isIncognito() || store.mode != Mode.NORMAL) return
        val now = System.currentTimeMillis()
        val draft = SuggestionRules.pick(db, activeBot.id, now, abliterated = store.isIncognito()) ?: return
        val id = db.addSuggestion(Suggestion(0, draft.text, draft.kind, draft.payload, "pending", now))
        store.items().add(UiItem.Suggestion(id, draft.text))
        notifyAndScroll()
    }

    private fun onSuggestionAdd(id: Long) {
        if (store.isIncognito()) return
        val s = db.suggestions().firstOrNull { it.id == id } ?: return
        db.setSuggestionStatus(id, "added")
        store.items().removeAll { it is UiItem.Suggestion && it.id == id }
        adapter.notifyDataSetChanged()
        internalNavigation = true
        startActivity(
            Intent(this, RoutineActivity::class.java)
                .putExtra("mode", store.mode.name)
                .putExtra("prefill", s.payload)
        )
    }

    private fun onSuggestionDismiss(id: Long) {
        if (store.isIncognito()) return
        db.setSuggestionStatus(id, "dismissed")
        store.items().removeAll { it is UiItem.Suggestion && it.id == id }
        adapter.notifyDataSetChanged()
    }

    /** Starts one durable background run for this bot. Never starts a second copy of the same active run. */
    private fun startBackgroundRun(prompt: String, shownText: String, botId: Long = activeBot.id, botName: String = activeBot.name, machineChoiceOverride: String? = null): Long {
        val existing = db.findActiveRun(botId, prompt)
        if (existing != null) {
            if (runUiBotId == botId) {
                store.items().add(UiItem.Agent("that run is already running in the background.", true))
                adapter.notifyDataSetChanged()
                scrollToBottom()
            }
            return existing.id
        }
        if (store.isIncognito()) {
            val id = db.addRun(botId, botName, prompt, "chat", System.currentTimeMillis())
            RunWorker.enqueue(applicationContext, id)
            return id
        }
        val now = System.currentTimeMillis()
        val current = MachineRuntime.local(this, db, now)
        val machines = MachineRuntime.all(this, db, now)
        val choice = machineChoiceOverride ?: MachineRules.parseChoice(prompt, machines, current.id)
        val pick = MachineRules.pick(prompt, machines, current.id, now, choice, MachineRules.needsLocalFiles(prompt), MachineRules.isLongRun(prompt))
        if (!pick.ok) {
            store.items().add(UiItem.Agent(pick.error.ifBlank { MachineRules.NO_MACHINE_LINE }, true))
            adapter.notifyDataSetChanged()
            scrollToBottom()
            return -1L
        }
        val isLocal = pick.machineId == current.id
        val id: Long
        if (isLocal) {
            id = db.addRunAssigned(botId, botName, prompt, "chat", now, pick.machineId, pick.name, choice, pick.reason)
            RunWorker.enqueue(applicationContext, id)
        } else {
            val pickedMachine = machines.first { it.id == pick.machineId }
            val settings = JSONObject().apply {
                put("source", "chat"); put("botId", botId); put("botName", botName)
            }
            id = HandoffRuntime.createHandoffRun(
                this, db, botId, botName, prompt, choice, pick.reason, settings,
                pickedMachine, current, now, "chat"
            )
        }
        if (runUiBotId != botId) { runUiBotId = botId; runStepIndex.clear() }
        val label = if (isLocal) "working in the background" else "Waiting for ${pick.name}"
        val note = if (isLocal) RunQueueRules.RUNNING_LINE else "On ${pick.name} · Queued at ${MachineRules.stamp(now)}"
        val cancelId = if (isLocal) "" else (try { db.run(id)?.handoffId.orEmpty() } catch (e: Exception) { "" })
        store.items().add(UiItem.Step(label, StepState.RUNNING, note = note, cancelHandoffId = cancelId))
        runStepIndex[id] = store.items().size - 1
        adapter.notifyDataSetChanged()
        scrollToBottom()
        mainHandler.removeCallbacks(runPoll)
        mainHandler.postDelayed(runPoll, 900)
        return id
    }

    /** Shows live plain progress and delivers each finished background run card once per process. */
    private fun refreshBackgroundRuns() {
        if (store.mode != Mode.NORMAL || store.isIncognito() || isFinishing || isDestroyed) return
        if (runUiBotId != activeBot.id) { runUiBotId = activeBot.id; runStepIndex.clear() }
        syncDraftItemsFromDb()
        val list = try { db.runs(30).filter { it.botId == activeBot.id }.sortedBy { it.startedAt } } catch (e: Exception) { return }
        val now = System.currentTimeMillis()
        val current = try { MachineRuntime.local(this, db, now) } catch (e: Exception) { MachineRules.newLocal(now, BuildConfig.VERSION_NAME) }
        val machines = try { MachineRuntime.all(this, db, now) } catch (e: Exception) { listOf(current) }
        val handoffs = try { db.allHandoffs().associateBy { it.id } } catch (e: Exception) { emptyMap() }
        var changed = false
        for (r in list) {
            val idx = runStepIndex[r.id]
            val h = r.handoffId.takeIf { it.isNotBlank() }?.let { handoffs[it] }
            val active = if (h != null) {
                HandoffRules.runStatus(h) == RunQueueStatus.QUEUED || HandoffRules.runStatus(h) == RunQueueStatus.RUNNING
            } else r.status == RunQueueStatus.QUEUED || r.status == RunQueueStatus.RUNNING
            val machineName = if (h != null) h.targetMachineName.ifBlank { r.machineName } else MachineRules.machineNameFor(r, machines, current)
            val machineLine = if (h != null) HandoffRules.machineLine(h, current.id)
                else if (r.machineId.isNotBlank() || r.machineName.isNotBlank()) "On $machineName" else ""
            val machine = if (h != null) machines.firstOrNull { it.id == h.targetMachineId } else MachineRules.resolveMachine(r, machines, current)
            val thereEnabled = machine != null && MachineRules.reachable(machine, now) && machine.id != current.id
            val machineNote = if (h != null) HandoffRules.retryNote(h, thereEnabled)
                else if (r.machineLost && !thereEnabled) "$machineName is not reachable now." else ""
            if (active) {
                val label = if (h != null) HandoffRules.activeLabel(h)
                    else if (r.machineId.isNotBlank() && r.machineId != current.id) "waiting for $machineName" else r.lastNote.ifBlank { "working in the background" }
                val note = if (h != null) HandoffRules.activeNote(h, current.id)
                    else if (machineLine.isNotBlank()) "$machineLine · ${RunQueueRules.RUNNING_LINE}" else RunQueueRules.RUNNING_LINE
                val cancelId = h?.id.orEmpty()
                if (idx != null && idx in store.items().indices && store.items()[idx] is UiItem.Step) {
                    val cur = store.items()[idx] as UiItem.Step
                    if (cur.label != label || cur.note != note || cur.cancelHandoffId != cancelId) {
                        store.items()[idx] = cur.copy(label = label, note = note, cancelHandoffId = cancelId)
                        adapter.notifyItemChanged(idx)
                    }
                } else {
                    // The active step can be gone after a chat reload from sync; always keep the live card.
                    store.items().add(UiItem.Step(label, StepState.RUNNING, note = note, cancelHandoffId = cancelId))
                    runStepIndex[r.id] = store.items().size - 1
                    changed = true
                    scrollToBottom()
                }
            } else if (!r.delivered) {
                updateModelText()
                val text = if (h != null) HandoffRules.cardText(h) else RunQueueRules.chatCardText(r, desktop = false)
                val card: UiItem.Agent = if (h != null) {
                    val offers = HandoffRules.retryOffers(h)
                    UiItem.Agent(
                        text,
                        isError = h.state != HandoffRules.STATE_DONE,
                        tryAgain = false,
                        retryRunId = r.id,
                        at = h.finishedAt.takeIf { it > 0L } ?: r.finishedAt,
                        machineLine = machineLine,
                        machineLost = false,
                        retryThereEnabled = thereEnabled,
                        machineNote = machineNote,
                        retryOffers = offers
                    )
                } else if (r.status == RunQueueStatus.INTERRUPTED)
                    UiItem.Agent(text, isError = true, tryAgain = true, retryRunId = r.id, at = r.finishedAt,
                        machineLine = machineLine, machineLost = r.machineLost, retryThereEnabled = thereEnabled, machineNote = machineNote)
                else UiItem.Agent(text, at = r.finishedAt, machineLine = machineLine)
                if (idx != null && idx in store.items().indices) store.items()[idx] = card
                else store.items().add(card)
                runStepIndex.remove(r.id)
                val addHistory = if (h != null) h.state == HandoffRules.STATE_DONE else r.status != RunQueueStatus.INTERRUPTED
                if (addHistory) {
                    store.history().add(ChatMessage("assistant", text))
                    try { memory.saveMessage("assistant", text) } catch (e: Exception) { }
                }
                db.markRunDelivered(r.id)
                changed = true
                scrollToBottom()
            } else if (idx != null && idx in store.items().indices && store.items()[idx] is UiItem.Step) {
                // A finished run from an earlier session: no stale spinner.
                store.items().removeAt(idx)
                runStepIndex.clear()
                changed = true
            }
        }
        if (changed) adapter.notifyDataSetChanged()
        syncDraftItemsFromDb()
    }

    // ---------- Piece 81: draft card helpers ----------

    private fun mergedChatItems(saved: List<ChatMessage>, cards: List<DraftCard>): List<UiItem> {
        data class Row(val at: Long, val order: Int, val msg: ChatMessage?, val card: DraftCard?)
        val rows = ArrayList<Row>()
        for (m in saved) rows.add(Row(m.at, 0, m, null))
        for (c in cards) rows.add(Row(c.createdAt, 1, null, c))
        rows.sortWith(compareBy<Row> { it.at }.thenBy { it.order })
        val out = mutableListOf<UiItem>()
        var lastDay = ""
        for (r in rows) {
            if (r.at > 0L) {
                val k = ChatDayRules.key(r.at)
                if (k != lastDay) {
                    lastDay = k
                    out.add(UiItem.Day(ChatDayRules.label(r.at), k))
                }
            }
            val m = r.msg
            if (m != null) {
                if (m.role == "user") out.add(UiItem.User(m.content, at = m.at))
                else out.add(UiItem.Agent(m.content, at = m.at))
            } else if (r.card != null) out.add(UiItem.Draft(r.card))
        }
        return out
    }

    private fun findRunForMachineRetry(id: Long): RunRecord? = try { db.run(id) } catch (e: Exception) { null }

    private fun findDraftCard(id: String): DraftCard? {
        val item = store.items().firstOrNull { it is UiItem.Draft && it.card.id == id } as? UiItem.Draft
        return item?.card
    }

    private fun addOrUpdateDraftItem(card: DraftCard) {
        val idx = store.items().indexOfFirst { it is UiItem.Draft && it.card.id == card.id }
        if (idx >= 0) {
            if ((store.items()[idx] as UiItem.Draft).card != card) {
                store.items()[idx] = UiItem.Draft(card)
                adapter.notifyItemChanged(idx)
            }
        } else {
            store.items().add(UiItem.Draft(card))
            adapter.notifyDataSetChanged()
            scrollToBottom()
        }
    }

    private fun persistDraftUpdate(card: DraftCard) {
        try { db.saveDraftCard(card); SyncHooks.saved() } catch (e: Exception) { }
        if (store.mode == Mode.NORMAL && !store.isIncognito()) addOrUpdateDraftItem(card)
    }

    /** Pulls cards saved by a background run into the open chat. Never sends anything. */
    private fun syncDraftItemsFromDb() {
        if (store.mode != Mode.NORMAL || store.isIncognito() || isFinishing || isDestroyed) return
        val cards = try { db.draftCardsFor(activeBot.id, memory.activeSessionId, activeChannelId) } catch (e: Exception) { return }
        if (cards.isEmpty()) return
        var changed = false
        for (c in cards) {
            val idx = store.items().indexOfFirst { it is UiItem.Draft && it.card.id == c.id }
            if (idx >= 0) {
                if ((store.items()[idx] as UiItem.Draft).card != c) {
                    store.items()[idx] = UiItem.Draft(c)
                    changed = true
                }
            } else {
                store.items().add(UiItem.Draft(c))
                changed = true
            }
        }
        if (changed) { adapter.notifyDataSetChanged(); scrollToBottom() }
    }

    private fun draftSinkFor(botId: Long, sessionId: Long = 0L): (DraftCard) -> Unit = { card ->
        try {
            val ch = activeChannelId
            val sid = if (card.sessionId > 0L) card.sessionId else if (sessionId > 0L) sessionId else db.ensureLatestSessionForBot(botId, System.currentTimeMillis(), ch)
            val saved = card.copy(botId = botId, sessionId = sid, channelId = ch)
            db.saveDraftCard(saved)
            SyncHooks.saved()
            runOnUiThread {
                if (store.mode == Mode.NORMAL && !store.isIncognito() && activeBot.id == botId) addOrUpdateDraftItem(saved)
            }
        } catch (e: Exception) { }
    }

    private fun deliverPendingResults(targetId: Long = -1L) {
        if (store.isIncognito() || deliveringResults) return
        deliverPendingRoutineRuns()
        val pending = db.pendingResultsForChannel(activeChannelId)
        if (pending.isEmpty()) {
            if (targetId > 0) {
                val r = db.result(targetId) ?: return
                val needle = "Scheduled job: ${r.jobText}"
                val idx = store.items().indexOfFirst { it is UiItem.Agent && it.text.startsWith(needle) }
                if (idx >= 0) chatList.post { (chatList.layoutManager as? LinearLayoutManager)?.scrollToPositionWithOffset(idx, 0) }
            }
            return
        }
        deliveringResults = true
        var targetIdx = -1
        try {
            for (r in pending) {
                val text = "Scheduled job: ${r.jobText}\n\n${r.resultText}"
                store.history().add(ChatMessage("assistant", text))
                memory.saveMessage("assistant", text)
                store.items().add(UiItem.Agent(text))
                if (r.id == targetId) targetIdx = store.items().size - 1
                if (!r.notified) {
                    store.items().add(UiItem.Agent("Notification permission is off, so this scheduled result waited inside the app.", true))
                }
                db.markResultDelivered(r.id)
                safeLog("JOB RESULT delivered id=${r.id} what=${r.jobText.take(60)}")
            }
            adapter.notifyDataSetChanged()
        } finally {
            deliveringResults = false
        }
        if (targetIdx >= 0) {
            chatList.post { (chatList.layoutManager as? LinearLayoutManager)?.scrollToPositionWithOffset(targetIdx, 0) }
        } else {
            scrollToBottom()
        }
    }

    private fun dp(v: Int): Int = (v * resources.displayMetrics.density).toInt()

    /** Opens the side menu: Automations, Library, Projects, bot contacts, past chats and the bottom bar. */
    private fun openSideMenu() {
        closeSideMenu()
        if (AppLockPrefs.enabled(this) && AppLock.machine.isCovered) return
        try {
            currentFocus?.clearFocus()
            val imm = getSystemService(Context.INPUT_METHOD_SERVICE) as? android.view.inputmethod.InputMethodManager
            imm?.hideSoftInputFromWindow(root.windowToken, 0)
        } catch (e: Exception) { }
        val p = Palettes.forMode(store.mode)
        val d = resources.displayMetrics.density
        val overlay = FrameLayout(this).apply {
            background = Ui.screenBackground(p)
            isClickable = true
            contentDescription = "Side menu"
        }
        val column = LinearLayout(this).apply { orientation = LinearLayout.VERTICAL }
        overlay.addView(column, FrameLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.MATCH_PARENT))

        // Top row: round search button on the left, close on the right.
        val top = LinearLayout(this).apply {
            orientation = LinearLayout.HORIZONTAL
            gravity = Gravity.CENTER_VERTICAL
            setPadding(dp(16), dp(8), dp(16), dp(8))
        }
        val search = ImageButton(this).apply {
            setImageResource(R.drawable.ic_search)
            contentDescription = "Search"
            setOnClickListener { openMenuActivity(SearchActivity::class.java) }
        }
        Ui.filledIconButton(search, p, d, p.cardTop, p.cardBottom, p.accentTop, 22f)
        top.addView(search, LinearLayout.LayoutParams(dp(44), dp(44)))
        top.addView(Space(this), LinearLayout.LayoutParams(0, 1, 1f))
        val close = ImageButton(this).apply {
            setImageResource(R.drawable.ic_close)
            contentDescription = "Close menu"
            setOnClickListener { closeSideMenu() }
        }
        Ui.iconButton(close, p, d)
        top.addView(close, LinearLayout.LayoutParams(dp(44), dp(44)))
        column.addView(top)

        val scroll = ScrollView(this).apply {
            isFillViewport = true
            clipToPadding = false
        }
        val list = LinearLayout(this).apply {
            orientation = LinearLayout.VERTICAL
            setPadding(dp(16), 0, dp(16), dp(12))
        }
        scroll.addView(list)
        column.addView(scroll, LinearLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, 0).apply { weight = 1f })

        fun rowBackground(): RippleDrawable = RippleDrawable(
            ColorStateList.valueOf(Ui.withAlpha(p.textPrimary, 0.10f)), null, null
        )

        fun menuRow(iconRes: Int, label: String, onClick: () -> Unit) {
            val row = LinearLayout(this).apply {
                orientation = LinearLayout.HORIZONTAL
                gravity = Gravity.CENTER_VERTICAL
                minimumHeight = dp(48)
                setPadding(dp(8), 0, dp(8), 0)
                background = rowBackground()
                isClickable = true
                contentDescription = label
                setOnClickListener { onClick() }
            }
            val icon = ImageView(this).apply {
                setImageResource(iconRes)
                imageTintList = ColorStateList.valueOf(p.accentTop)
            }
            row.addView(icon, LinearLayout.LayoutParams(dp(24), dp(24)))
            row.addView(TextView(this).apply {
                text = label
                textSize = 15.5f
                setTextColor(p.textPrimary)
                setPadding(dp(14), 0, 0, 0)
            }, LinearLayout.LayoutParams(0, ViewGroup.LayoutParams.WRAP_CONTENT, 1f))
            val chev = ImageView(this).apply {
                setImageResource(R.drawable.ic_chevron_right)
                imageTintList = ColorStateList.valueOf(Ui.withAlpha(p.textSecondary, 0.7f))
            }
            row.addView(chev, LinearLayout.LayoutParams(dp(20), dp(20)))
            list.addView(row, LinearLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.WRAP_CONTENT))
        }

        fun sectionTitle(text: String) = TextView(this).apply {
            this.text = text
            textSize = 12.5f
            setTextColor(p.textSecondary)
            letterSpacing = 0.06f
            setPadding(dp(8), dp(14), dp(8), dp(4))
        }

        // Piece 84: clear command palette entry point at the top of the side menu.
        menuRow(R.drawable.ic_search, "Command palette") { closeSideMenu(); openPalette() }

        // Piece 44: one clear list of areas. Every feature is inside its area hub.
        list.addView(sectionTitle("Areas"))
        menuRow(R.drawable.ic_people, "Bots") {
            closeSideMenu()
            openMenuActivity(OptionsActivity::class.java, area = OptionsMap.AREA_BOTS)
        }
        menuRow(R.drawable.ic_new_chat, "Chat") { closeSideMenu() }
        menuRow(R.drawable.ic_star, "AI") {
            closeSideMenu()
            openMenuActivity(OptionsActivity::class.java, area = OptionsMap.AREA_AI)
        }
        menuRow(R.drawable.ic_globe, "Computer") {
            closeSideMenu()
            openMenuActivity(OptionsActivity::class.java, area = OptionsMap.AREA_COMPUTER)
        }
        menuRow(R.drawable.ic_apps, "Apps") {
            closeSideMenu()
            openMenuActivity(OptionsActivity::class.java, area = OptionsMap.AREA_APPS)
        }
        menuRow(R.drawable.ic_clock, "Automations") {
            closeSideMenu()
            openMenuActivity(OptionsActivity::class.java, area = OptionsMap.AREA_AUTOMATIONS)
        }
        val approvalCount = approvalWaitingCount()
        menuRow(R.drawable.ic_check, "Approvals" + ApprovalInboxRules.badgeSuffix(approvalCount)) {
            closeSideMenu()
            openMenuActivity(OptionsActivity::class.java, area = OptionsMap.AREA_APPROVALS)
        }
        menuRow(R.drawable.ic_folder, "Files") {
            closeSideMenu()
            openFiles()
        }
        menuRow(R.drawable.ic_apps, "Tools") {
            closeSideMenu()
            openTools()
        }
        menuRow(R.drawable.ic_settings, "Settings") {
            closeSideMenu()
            openMenuActivity(OptionsActivity::class.java)
        }

        if (store.isIncognito()) {
            list.addView(TextView(this).apply {
                text = MenuRules.ABL_EMPTY_LINE
                textSize = 14f
                setTextColor(p.textSecondary)
                setLineSpacing(4f * d, 1f)
                setPadding(dp(8), dp(18), dp(8), dp(8))
            })
        } else {
            val nowMenu = System.currentTimeMillis()
            val allBots = db.bots().filter { !it.archived }
            val waitingMenu = try { db.waitingApprovals() } catch (e: Exception) { emptyList() }
            val runsMenu = try { db.runs(30) } catch (e: Exception) { emptyList() }
            val allSessions = try { db.sessionsInChannel(activeChannelId, false) } catch (e: Exception) { emptyList<ChatSession>() }
            val sections = ChatOrgRules.organizeBots(allBots, includeHidden = false)
            list.addView(sectionTitle("Bots"))
            if (sections.isEmpty()) {
                list.addView(TextView(this).apply {
                    text = MenuRules.EMPTY_BOTS_LINE
                    textSize = 14f
                    setTextColor(p.textSecondary)
                    setPadding(dp(8), dp(6), dp(8), dp(8))
                })
                menuRow(R.drawable.ic_people, "New bot") { openMenuActivity(BotsActivity::class.java, newBot = true) }
            } else {
                for (sec in sections) {
                    list.addView(TextView(this).apply {
                        text = sec.name
                        textSize = 11.5f
                        setTextColor(p.textSecondary)
                        letterSpacing = 0.06f
                        setPadding(dp(8), dp(8), dp(8), dp(2))
                    })
                    for (c in sec.bots) {
                        val waitN = BotPresenceRules.waitingFor(waitingMenu, c.id, c.name)
                        val live = ChatOrgRules.liveState(c, runsMenu.filter { it.botId == c.id }, waitN, busy && c.id == activeBot.id)
                        val unreadN = ChatOrgRules.unreadForBot(allSessions, c.id) + waitN
                        val row = LinearLayout(this).apply {
                            orientation = LinearLayout.HORIZONTAL
                            gravity = Gravity.CENTER_VERTICAL
                            minimumHeight = dp(58)
                            setPadding(dp(8), 4, dp(8), 4)
                            background = rowBackground()
                            isClickable = true
                            contentDescription = "Chat with ${c.name}, ${live.label}"
                            setOnClickListener { switchBotFromMenu(c.id) }
                        }
                        val avatar = TextView(this).apply {
                            text = BotPresenceRules.initials(c.name)
                            textSize = 16f
                            setTypeface(typeface, Typeface.BOLD)
                            setTextColor(0xFFFFFFFF.toInt())
                            gravity = Gravity.CENTER
                            background = Ui.rounded(d, BotColors.of(c), null, 0f, 20f)
                        }
                        row.addView(avatar, LinearLayout.LayoutParams(dp(40), dp(40)))
                        val txt = LinearLayout(this).apply { orientation = LinearLayout.VERTICAL; setPadding(dp(12), 0, 0, 0) }
                        txt.addView(TextView(this).apply {
                            text = c.name + if (c.pinned) " · Pinned" else ""
                            textSize = 15.5f
                            setTextColor(p.textPrimary)
                            maxLines = 1
                            ellipsize = android.text.TextUtils.TruncateAt.END
                        })
                        txt.addView(TextView(this).apply {
                            text = "${live.label} · ${live.line}"
                            textSize = 12.5f
                            setTextColor(p.textSecondary)
                            maxLines = 1
                            ellipsize = android.text.TextUtils.TruncateAt.END
                        })
                        row.addView(txt, LinearLayout.LayoutParams(0, ViewGroup.LayoutParams.WRAP_CONTENT, 1f))
                        if (unreadN > 0) {
                            row.addView(TextView(this).apply {
                                text = unreadN.toString()
                                textSize = 12f
                                setTypeface(typeface, Typeface.BOLD)
                                setTextColor(0xFFFFFFFF.toInt())
                                gravity = Gravity.CENTER
                                background = Ui.rounded(d, p.accentTop, null, 0f, 12f)
                                setPadding(dp(7), dp(2), dp(7), dp(2))
                            })
                        }
                        list.addView(row, LinearLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.WRAP_CONTENT))
                    }
                }
            }

            list.addView(sectionTitle("Chats"))
            val totalUnread = ChatOrgRules.totalUnread(allSessions, waitingMenu.size)
            menuRow(R.drawable.ic_new_chat, if (totalUnread > 0) "Chats · $totalUnread unread" else "Chats") { closeSideMenu(); openChatsDialog() }
            menuRow(android.R.drawable.ic_menu_search, "Find in chat") { closeSideMenu(); openFindDialog() }
            val grouped = ChatOrgRules.groupChats(allSessions, nowMenu)
            if (grouped.isEmpty()) {
                list.addView(TextView(this).apply {
                    text = "No saved chats yet."
                    textSize = 13.5f
                    setTextColor(p.textSecondary)
                    setPadding(dp(8), dp(4), dp(8), dp(8))
                })
            }
            for ((label, items) in grouped) {
                list.addView(TextView(this).apply {
                    text = label
                    textSize = 11.5f
                    setTextColor(p.textSecondary)
                    letterSpacing = 0.06f
                    setPadding(dp(8), dp(8), dp(8), dp(2))
                })
                for (s in items) {
                    val bot = allBots.firstOrNull { it.id == s.botId } ?: continue
                    val title = s.title.ifBlank { "New chat" }
                    val time = ChatOrgRules.timeLabel(s.updatedAt.takeIf { it > 0 } ?: s.createdAt, nowMenu)
                    val last = s.lastLine.replace(Regex("\\s+"), " ").take(48)
                    val row = LinearLayout(this).apply {
                        orientation = LinearLayout.HORIZONTAL
                        gravity = Gravity.CENTER_VERTICAL
                        minimumHeight = dp(58)
                        setPadding(dp(8), 4, dp(8), 4)
                        background = rowBackground()
                        isClickable = true
                        contentDescription = "Open chat ${bot.name}: $title"
                        setOnClickListener { openSessionFromMenu(bot.id, s.id) }
                        setOnLongClickListener { showSessionMenu(bot.id, s); true }
                    }
                    val av = TextView(this).apply {
                        text = BotPresenceRules.initials(bot.name)
                        textSize = 14f
                        setTypeface(typeface, Typeface.BOLD)
                        setTextColor(0xFFFFFFFF.toInt())
                        gravity = Gravity.CENTER
                        background = Ui.rounded(d, BotColors.of(bot), null, 0f, 18f)
                    }
                    row.addView(av, LinearLayout.LayoutParams(dp(36), dp(36)))
                    val txt = LinearLayout(this).apply { orientation = LinearLayout.VERTICAL; setPadding(dp(10), 0, 0, 0) }
                    txt.addView(TextView(this).apply {
                        text = bot.name + " · " + title + if (s.pinned) " · Pinned" else ""
                        textSize = 14.5f
                        setTextColor(p.textPrimary)
                        maxLines = 1
                        ellipsize = android.text.TextUtils.TruncateAt.END
                    })
                    txt.addView(TextView(this).apply {
                        text = (if (s.unread > 0) "● " else "") + (if (last.isNotBlank()) last + " · " else "") + time
                        textSize = 12.5f
                        setTextColor(if (s.unread > 0) p.accentTop else p.textSecondary)
                        maxLines = 1
                        ellipsize = android.text.TextUtils.TruncateAt.END
                    })
                    row.addView(txt, LinearLayout.LayoutParams(0, ViewGroup.LayoutParams.WRAP_CONTENT, 1f))
                    if (s.unread > 0) {
                        row.addView(TextView(this).apply {
                            text = s.unread.toString()
                            textSize = 12f
                            setTypeface(typeface, Typeface.BOLD)
                            setTextColor(0xFFFFFFFF.toInt())
                            gravity = Gravity.CENTER
                            background = Ui.rounded(d, p.accentTop, null, 0f, 12f)
                            setPadding(dp(7), dp(2), dp(7), dp(2))
                        })
                    }
                    list.addView(row, LinearLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.WRAP_CONTENT))
                }
            }
        }

        column.addView(View(this).apply { setBackgroundColor(p.cardStroke) }, LinearLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, dp(1)))

        // Bottom bar: avatar, new chat icon and a Chat pill in Rook's style.
        val bottom = LinearLayout(this).apply {
            orientation = LinearLayout.HORIZONTAL
            gravity = Gravity.CENTER_VERTICAL
            setPadding(dp(16), dp(10), dp(16), dp(10))
        }
        val avatarColor = if (store.isIncognito()) p.accentTop else BotColors.of(activeBot.color)
        val avatarLabel = if (store.isIncognito()) "R" else MenuRules.initial(activeBot.name)
        val avatar = TextView(this).apply {
            text = avatarLabel
            textSize = 16f
            setTypeface(typeface, Typeface.BOLD)
            setTextColor(0xFFFFFFFF.toInt())
            gravity = Gravity.CENTER
            background = Ui.rounded(d, avatarColor, null, 0f, 22f)
            contentDescription = "Bots"
            isClickable = true
            setOnClickListener {
                closeSideMenu()
                openBots()
            }
        }
        bottom.addView(avatar, LinearLayout.LayoutParams(dp(44), dp(44)))
        bottom.addView(Space(this), LinearLayout.LayoutParams(0, 1, 1f))
        val newChat = ImageButton(this).apply {
            setImageResource(R.drawable.ic_new_chat)
            contentDescription = "New chat"
            setOnClickListener {
                closeSideMenu()
                startNewChat()
            }
        }
        Ui.filledIconButton(newChat, p, d, p.inputBarFill, p.inputFill, p.textPrimary, 22f)
        bottom.addView(newChat, LinearLayout.LayoutParams(dp(44), dp(44)).apply { marginEnd = dp(10) })
        val chatPill = Button(this).apply {
            text = "Chat"
            isAllCaps = false
            textSize = 15f
            minHeight = dp(44)
            minWidth = dp(92)
            setPadding(dp(22), 0, dp(22), 0)
            contentDescription = "Back to chat"
            setOnClickListener { closeSideMenu() }
        }
        Ui.primaryButton(chatPill, p, d, 22f)
        bottom.addView(chatPill, LinearLayout.LayoutParams(ViewGroup.LayoutParams.WRAP_CONTENT, dp(44)))
        column.addView(bottom)

        root.addView(overlay, FrameLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.MATCH_PARENT))
        // The root content view handles window insets, so read them once here for this overlay.
        val wi = ViewCompat.getRootWindowInsets(root)
        if (wi != null) {
            val bars = wi.getInsets(WindowInsetsCompat.Type.systemBars() or WindowInsetsCompat.Type.displayCutout())
            column.setPadding(bars.left, bars.top, bars.right, bars.bottom)
        }
        menuOverlay = overlay
    }

    // ---------- in-chat browser card ----------

    private fun ensureBrowser(): InChatBrowser {
        browser?.let { return it }
        val b = InChatBrowser(this, store.isIncognito(), Palettes.forMode(store.mode))
        b.onState = { st -> onBrowserState(st) }
        b.onClosed = { onBrowserClosed(b) }
        b.onPasswordField = { url, has -> onBrowserPasswordField(b, url, has) }
        b.onVaultFilled = { site, ok -> onVaultFilled(site, ok) }
        b.onSignInDoneForVault = { url, title -> offerSaveLogin(url, title) }
        browser = b
        BrowserBridge.host = b
        return b
    }

    private fun openPreviewHtml(displayUrl: String, html: String) {
        if (isFinishing || isDestroyed) {
            BrowserBridge.deliverInitial(PageInfo(displayUrl, "", "", "The browser is not open."))
            return
        }
        val b = ensureBrowser()
        lifecycleScope.launch {
            val info = try {
                b.loadHtml(displayUrl, html)
            } catch (e: kotlinx.coroutines.CancellationException) {
                throw e
            } catch (e: Exception) {
                PageInfo(displayUrl, "", "", "Could not open the demo page: ${e.message ?: "unknown error"}")
            }
            BrowserBridge.deliverInitial(info)
        }
    }

    private fun openBrowserUrl(url: String) {
        if (isFinishing || isDestroyed) {
            BrowserBridge.deliverInitial(PageInfo(url, "", "", "The browser is not open."))
            return
        }
        val b = ensureBrowser()
        lifecycleScope.launch {
            val info = try {
                b.load(url)
            } catch (e: kotlinx.coroutines.CancellationException) {
                throw e
            } catch (e: Exception) {
                PageInfo(url, "", "", "Could not open the page: ${e.message ?: "unknown error"}")
            }
            BrowserBridge.deliverInitial(info)
        }
    }

    private fun onBrowserState(st: BrowserUiState) {
        val item = UiItem.Browser(st.url, st.status, st.action, st.takenOver, browserExpanded, st.fillSite, st.fillMatch)
        val items = store.items()
        val idx = items.indexOfFirst { it is UiItem.Browser }
        if (idx >= 0) {
            items[idx] = item
            adapter.notifyItemChanged(idx, "browser")
        } else {
            items.add(item)
            adapter.notifyDataSetChanged()
            scrollToBottom()
        }
        updateBrowserSheet(st)
        if (!browserExpanded) browser?.let { syncBrowserAttachment() }
    }

    /** Finds a saved login for the page. Passes only the site name to the browser bar. */
    private fun onBrowserPasswordField(b: InChatBrowser, url: String, hasPassword: Boolean) {
        if (store.mode != Mode.NORMAL || store.isIncognito() || !hasPassword) {
            b.setFillBar("", false)
            return
        }
        val info = try { VaultStore(db).matchInfo(url) } catch (e: Exception) { null }
        if (info == null) b.setFillBar("", false) else b.setFillBar(info.site, info.matched)
    }

    /** Fill from vault was tapped. Requires an unlocked Vault; never fills a non-matching site without a pick. */
    private fun handleVaultFill() {
        if (store.mode != Mode.NORMAL || store.isIncognito()) return
        if (browser == null) return
        if (!VaultSession.isUnlocked()) {
            Toast.makeText(this, "Vault is locked. Open Options > Vault and enter your PIN to unlock it.", Toast.LENGTH_LONG).show()
            return
        }
        doVaultFill()
    }

    private fun doVaultFill() {
        val b = browser ?: return
        if (store.mode != Mode.NORMAL || store.isIncognito()) return
        val pageUrl = b.pageUrlForFill()
        val vault = try { VaultStore(db) } catch (e: Exception) { null } ?: return
        val all = try { vault.logins(activeBot.id) } catch (e: Exception) { emptyList() }
        if (all.isEmpty()) {
            Toast.makeText(this, "No saved logins in the Vault yet.", Toast.LENGTH_SHORT).show()
            return
        }
        val matches = VaultRules.matching(all, pageUrl)
        if (matches.size == 1) {
            fillVaultLogin(b, vault, matches[0])
        } else {
            showVaultLoginPicker(vault, all, matches, pageUrl)
        }
    }

    private fun showVaultLoginPicker(vault: VaultStore, all: List<VaultLogin>, matches: List<VaultLogin>, pageUrl: String) {
        val d = resources.displayMetrics.density
        fun dp(v: Int) = (v * d).toInt()
        val p = Palettes.forMode(store.mode)
        val box = LinearLayout(this).apply {
            orientation = LinearLayout.VERTICAL
            setPadding(dp(18), dp(8), dp(18), 0)
        }
        val search = EditText(this).apply {
            hint = "Search saved logins"
            textSize = 14f
            setTextColor(p.inputText)
            setHintTextColor(p.inputHint)
            background = Ui.gradient(d, p.inputFill, p.inputFill, p.inputStroke, 1f, 10f)
            setPadding(dp(10), dp(8), dp(10), dp(8))
            isSingleLine = true
        }
        box.addView(search)
        val list = LinearLayout(this).apply { orientation = LinearLayout.VERTICAL }
        val scroll = ScrollView(this).apply { addView(list) }
        box.addView(scroll, LinearLayout.LayoutParams(LinearLayout.LayoutParams.MATCH_PARENT, dp(260)).apply { topMargin = dp(8) })
        val dialog = AlertDialog.Builder(this)
            .setTitle(if (matches.isEmpty()) "Choose a saved login" else "Choose a matching login")
            .setView(box)
            .setNegativeButton("Cancel", null)
            .create()
        fun rebuild() {
            list.removeAllViews()
            val q = search.text.toString()
            val rows = VaultRules.search(if (matches.isEmpty()) all else matches + all.filter { l -> matches.none { it.id == l.id } }, q)
            if (rows.isEmpty()) {
                list.addView(TextView(this).apply {
                    text = "No saved logins match \"${q.trim()}\"."
                    textSize = 13.5f
                    setTextColor(p.textSecondary)
                    setPadding(dp(4), dp(8), dp(4), dp(8))
                })
            }
            for (l in rows) {
                val tv = TextView(this).apply {
                    text = "${l.site}\n${l.username} · ${VaultRules.siteFromUrl(l.url)}"
                    textSize = 14f
                    setTextColor(p.textPrimary)
                    setPadding(dp(8), dp(10), dp(8), dp(10))
                    isClickable = true
                    setOnClickListener {
                        dialog.dismiss()
                        fillVaultLogin(browser ?: return@setOnClickListener, vault, l)
                    }
                }
                list.addView(tv)
            }
        }
        search.addTextChangedListener(object : android.text.TextWatcher {
            override fun beforeTextChanged(s: CharSequence?, start: Int, count: Int, after: Int) {}
            override fun onTextChanged(s: CharSequence?, start: Int, before: Int, count: Int) { rebuild() }
            override fun afterTextChanged(s: android.text.Editable?) {}
        })
        rebuild()
        dialog.show()
    }

    /** Decrypts the one password only for the page fill. It is never placed in chat, steps, logs or model text. */
    private fun fillVaultLogin(b: InChatBrowser, vault: VaultStore, login: VaultLogin) {
        val pw = try { vault.password(login.id) } catch (e: Exception) { null }
        if (pw.isNullOrEmpty()) {
            Toast.makeText(this, VaultRules.NO_PASSWORD, Toast.LENGTH_LONG).show()
            return
        }
        b.fillLogin(login.site, login.username, pw)
    }

    /** Adds a plain step line after a fill. The password never appears here. */
    private fun onVaultFilled(site: String, ok: Boolean) {
        if (store.mode != Mode.NORMAL || store.isIncognito() || isFinishing || isDestroyed) return
        val label = if (ok) VaultRules.fillStepLabel(site) else "Could not fill saved login for ${site.trim()}"
        store.items().add(UiItem.Step(label, if (ok) StepState.DONE else StepState.FAILED))
        adapter.notifyDataSetChanged()
        scrollToBottom()
    }

    /** Piece 67: after Corbin signs in on a page, offer to save that login in the Vault. Never captures the password. */
    private fun offerSaveLogin(url: String, title: String) {
        if (store.mode != Mode.NORMAL || store.isIncognito() || isFinishing || isDestroyed) return
        val site = VaultRules.siteFromUrl(url).ifBlank { title.trim() }
        if (site.isBlank()) return
        AlertDialog.Builder(this)
            .setTitle(VaultRules.SAVE_OFFER_TITLE)
            .setMessage(VaultRules.SAVE_OFFER_BODY)
            .setPositiveButton(VaultRules.SAVE_OFFER_BUTTON) { _, _ ->
                try {
                    val i = Intent(this, VaultActivity::class.java)
                        .putExtra("prefill_url", url)
                        .putExtra("prefill_site", site)
                        .putExtra("prefill_bot", activeBot.id)
                    startActivity(i)
                } catch (e: Exception) { }
            }
            .setNegativeButton(VaultRules.SAVE_OFFER_DISMISS, null)
            .show()
    }

    private fun onBrowserClosed(b: InChatBrowser) {
        if (browser !== b) return
        if (browserExpanded) closeBrowserSheet(reattach = false)
        if (BrowserBridge.host === b) BrowserBridge.host = null
        browser = null
        browserSlot = null
        val items = store.items()
        if (items.removeAll { it is UiItem.Browser }) adapter.notifyDataSetChanged()
    }

    private fun closeInChatBrowser() {
        val b = browser ?: return
        b.closeBrowser()
    }

    /** Keeps the one WebView attached to either the chat card or the full-screen sheet. */
    private fun syncBrowserAttachment() {
        val b = browser ?: return
        if (browserExpanded) {
            browserSheetSlot?.let { b.attachTo(it) }
        } else {
            browserSlot?.let { b.attachTo(it) }
        }
    }

    private fun openBrowserSheet() {
        val b = browser ?: return
        if (browserExpanded) return
        val p = Palettes.forMode(store.mode)
        val d = resources.displayMetrics.density
        val sheet = FrameLayout(this).apply {
            background = Ui.screenBackground(p)
            isClickable = true
            contentDescription = "Browser full screen"
        }
        val col = LinearLayout(this).apply { orientation = LinearLayout.VERTICAL }
        sheet.addView(col, FrameLayout.LayoutParams(
            FrameLayout.LayoutParams.MATCH_PARENT, FrameLayout.LayoutParams.MATCH_PARENT))

        val head = LinearLayout(this).apply {
            orientation = LinearLayout.HORIZONTAL
            gravity = android.view.Gravity.CENTER_VERTICAL
        }
        val statusTv = TextView(this).apply {
            textSize = 15f
            maxLines = 2
            ellipsize = android.text.TextUtils.TruncateAt.END
            setTextColor(p.textPrimary)
            text = b.state.status
        }
        head.addView(statusTv, LinearLayout.LayoutParams(0, LinearLayout.LayoutParams.WRAP_CONTENT, 1f))
        val close = ImageButton(this).apply {
            setImageResource(R.drawable.ic_close)
            contentDescription = "Close browser and return to chat"
            setOnClickListener { closeBrowserSheet() }
        }
        Ui.iconButton(close, p, d)
        head.addView(close, LinearLayout.LayoutParams(dp(44), dp(44)))
        col.addView(head)

        val actionTv = TextView(this).apply {
            textSize = 12.5f
            maxLines = 2
            ellipsize = android.text.TextUtils.TruncateAt.END
            setTextColor(p.accentTop)
        }
        val actionParams = LinearLayout.LayoutParams(
            LinearLayout.LayoutParams.MATCH_PARENT, LinearLayout.LayoutParams.WRAP_CONTENT)
        actionParams.topMargin = dp(2)
        actionParams.leftMargin = dp(4)
        col.addView(actionTv, actionParams)

        val sheetFillBar = LinearLayout(this).apply {
            orientation = LinearLayout.HORIZONTAL
            gravity = android.view.Gravity.CENTER_VERTICAL
            visibility = View.GONE
        }
        val sheetFillSite = TextView(this).apply {
            textSize = 12.5f
            maxLines = 1
            ellipsize = android.text.TextUtils.TruncateAt.END
            setTextColor(p.textSecondary)
        }
        sheetFillBar.addView(sheetFillSite, LinearLayout.LayoutParams(0, LinearLayout.LayoutParams.WRAP_CONTENT, 1f))
        val sheetFill = Button(this).apply {
            text = VaultRules.FILL_LABEL
            isAllCaps = false
            textSize = 13f
            stateListAnimator = null
            minHeight = dp(36)
            minWidth = 0
            setPadding(dp(12), 0, dp(12), 0)
        }
        Ui.primaryButton(sheetFill, p, d, 12f)
        sheetFillBar.addView(sheetFill, LinearLayout.LayoutParams(
            LinearLayout.LayoutParams.WRAP_CONTENT, dp(36)))
        val sheetFillParams = LinearLayout.LayoutParams(
            LinearLayout.LayoutParams.MATCH_PARENT, LinearLayout.LayoutParams.WRAP_CONTENT)
        sheetFillParams.topMargin = dp(6)
        col.addView(sheetFillBar, sheetFillParams)

        val slot = FrameLayout(this).apply {
            background = Ui.rounded(d, p.stepFill, p.cardStroke, 1f, 12f)
            clipToOutline = true
            outlineProvider = android.view.ViewOutlineProvider.BACKGROUND
            contentDescription = "Live web page full screen"
        }
        val slotParams = LinearLayout.LayoutParams(
            LinearLayout.LayoutParams.MATCH_PARENT, 0, 1f)
        slotParams.topMargin = dp(8)
        col.addView(slot, slotParams)

        val row = LinearLayout(this).apply {
            orientation = LinearLayout.HORIZONTAL
        }
        val take = Button(this).apply {
            text = "Take over"
            isAllCaps = false
            textSize = 16f
            stateListAnimator = null
            minHeight = dp(48)
            minWidth = 0
            setPadding(dp(6), 0, dp(6), 0)
        }
        val done = Button(this).apply {
            text = "I'm done in"
            isAllCaps = false
            textSize = 16f
            stateListAnimator = null
            minHeight = dp(48)
            minWidth = 0
            setPadding(dp(6), 0, dp(6), 0)
        }
        row.addView(take, LinearLayout.LayoutParams(0, dp(48), 1f))
        val doneParams = LinearLayout.LayoutParams(0, dp(48), 1f)
        doneParams.leftMargin = dp(8)
        row.addView(done, doneParams)
        val rowParams = LinearLayout.LayoutParams(
            LinearLayout.LayoutParams.MATCH_PARENT, LinearLayout.LayoutParams.WRAP_CONTENT)
        rowParams.topMargin = dp(10)
        col.addView(row, rowParams)

        root.addView(sheet, FrameLayout.LayoutParams(
            FrameLayout.LayoutParams.MATCH_PARENT, FrameLayout.LayoutParams.MATCH_PARENT))

        browserSheet = sheet
        browserSheetColumn = col
        browserSheetSlot = slot
        browserSheetStatus = statusTv
        browserSheetAction = actionTv
        browserSheetTake = take
        browserSheetDone = done
        browserSheetFillBar = sheetFillBar
        browserSheetFillSite = sheetFillSite
        browserSheetFill = sheetFill
        browserExpanded = true
        applyBrowserSheetInsets()
        updateBrowserSheet(b.state)
        // Wait until the sheet has been measured and laid out before moving the WebView into its slot.
        // Moving it into a 0x0 slot leaves the page surface blank.
        root.postDelayed({
            if (browserExpanded && browserSheetSlot != null) {
                applyBrowserSheetInsets()
                syncBrowserAttachment()
                b.refresh()
            }
        }, 120)
        val idx = store.items().indexOfFirst { it is UiItem.Browser }
        if (idx >= 0) {
            val cur = store.items()[idx] as UiItem.Browser
            store.items()[idx] = cur.copy(expanded = true)
        }
    }

    private fun updateBrowserSheet(st: BrowserUiState) {
        val p = Palettes.forMode(store.mode)
        val d = resources.displayMetrics.density
        browserSheetStatus?.let { tv ->
            tv.text = st.status
            tv.setTextColor(p.textPrimary)
        }
        browserSheetAction?.let { tv ->
            if (st.action.isBlank()) {
                tv.visibility = View.GONE
            } else {
                tv.visibility = View.VISIBLE
                tv.text = st.action
                tv.setTextColor(p.accentTop)
            }
        }
        browserSheetFillBar?.let { bar ->
            if (st.fillSite.isNotBlank()) {
                bar.visibility = View.VISIBLE
                browserSheetFillSite?.text = if (st.fillMatch) "Saved login for ${st.fillSite}" else "Saved logins"
                browserSheetFillSite?.setTextColor(p.textSecondary)
                browserSheetFill?.let { btn ->
                    btn.text = VaultRules.FILL_LABEL
                    Ui.primaryButton(btn, p, d, 12f)
                    btn.setOnClickListener { handleVaultFill() }
                }
            } else {
                bar.visibility = View.GONE
                browserSheetFill?.setOnClickListener(null)
            }
        }
        val take = browserSheetTake ?: return
        val done = browserSheetDone ?: return
        if (st.takenOver) {
            take.visibility = View.GONE
            done.visibility = View.VISIBLE
            Ui.primaryButton(done, p, d, 14f)
            done.isEnabled = true
            done.alpha = 1f
            done.setOnClickListener { browser?.doneIn() }
        } else {
            take.visibility = View.VISIBLE
            Ui.primaryButton(take, p, d, 14f)
            take.isEnabled = true
            take.alpha = 1f
            take.setOnClickListener { browser?.takeOver() }
            done.visibility = View.VISIBLE
            Ui.quietButton(done, p, d, 14f)
            done.isEnabled = false
            done.alpha = 0.45f
            done.setOnClickListener(null)
        }
    }

    private fun applyBrowserSheetInsets() {
        val col = browserSheetColumn ?: return
        val wi = ViewCompat.getRootWindowInsets(root) ?: return
        val bars = wi.getInsets(WindowInsetsCompat.Type.systemBars() or WindowInsetsCompat.Type.displayCutout() or WindowInsetsCompat.Type.ime())
        col.setPadding(dp(14), dp(6) + bars.top, dp(14), dp(6) + bars.bottom)
    }

    private fun closeBrowserSheet(reattach: Boolean = true) {
        val sheet = browserSheet ?: return
        browserSheet = null
        browserExpanded = false
        if (reattach) browser?.detach()
        root.removeView(sheet)
        browserSheetColumn = null
        browserSheetSlot = null
        browserSheetStatus = null
        browserSheetAction = null
        browserSheetTake = null
        browserSheetDone = null
        browserSheetFillBar = null
        browserSheetFillSite = null
        browserSheetFill = null
        if (!reattach) return
        val idx = store.items().indexOfFirst { it is UiItem.Browser }
        if (idx >= 0) {
            val cur = store.items()[idx] as UiItem.Browser
            store.items()[idx] = cur.copy(expanded = false)
            adapter.notifyItemChanged(idx)
        }
        chatList.post {
            syncBrowserAttachment()
            browser?.refresh()
        }
    }

    @Deprecated("Back closes the side menu before it leaves the chat.")
    override fun onBackPressed() {
        if (paletteOverlay != null) {
            closePalette()
            return
        }
        if (browserSheet != null) {
            closeBrowserSheet()
            return
        }
        if (menuOverlay != null) {
            closeSideMenu()
            return
        }
        @Suppress("DEPRECATION")
        super.onBackPressed()
    }

    private fun closeSideMenu() {
        menuOverlay?.let { root.removeView(it) }
        menuOverlay = null
    }

    // ---- Piece 84: one command palette that finds and opens real things on this phone. ----
    private fun paletteRecents(): List<String> {
        val raw = getSharedPreferences("rook_palette", MODE_PRIVATE).getString("recents", "") ?: ""
        val out = mutableListOf<String>()
        try {
            val a = org.json.JSONArray(raw)
            for (i in 0 until a.length()) a.optString(i).takeIf { it.isNotBlank() }?.let { out.add(it) }
        } catch (e: Exception) { }
        return out
    }

    private fun savePaletteRecents(list: List<String>) {
        try {
            getSharedPreferences("rook_palette", MODE_PRIVATE).edit()
                .putString("recents", org.json.JSONArray(list).toString()).apply()
        } catch (e: Exception) { }
    }

    private fun paletteScreens(): List<CommandPaletteEntry> {
        val handled = setOf(
            OptionsMap.TARGET_BOTS, OptionsMap.TARGET_NEW_BOT, OptionsMap.TARGET_MEMORY, OptionsMap.TARGET_CHAT,
            OptionsMap.TARGET_GROUP_CHATS, OptionsMap.TARGET_TEAMS, OptionsMap.TARGET_MODELS, OptionsMap.TARGET_ADD_PROVIDER,
            OptionsMap.TARGET_SETTINGS_AI, OptionsMap.TARGET_SETTINGS_APP, OptionsMap.TARGET_SYNC, OptionsMap.TARGET_MACHINES,
            OptionsMap.TARGET_VAULT, OptionsMap.TARGET_BOOKINGS, OptionsMap.TARGET_PAYMENTS, OptionsMap.TARGET_MY_DETAILS,
            OptionsMap.TARGET_PAYMENT_CARD, OptionsMap.TARGET_MY_EMAIL, OptionsMap.TARGET_LIBRARY, OptionsMap.TARGET_FILES,
            OptionsMap.TARGET_WORKSHOP, OptionsMap.TARGET_DASHBOARD, OptionsMap.TARGET_WEEK, OptionsMap.TARGET_REPORT,
            OptionsMap.TARGET_LAPTOP, OptionsMap.TARGET_CONNECTORS, OptionsMap.TARGET_CLOUD, OptionsMap.TARGET_TOOLS,
            OptionsMap.TARGET_ROUTINES, OptionsMap.TARGET_SCHEDULED, OptionsMap.TARGET_TRIGGERS, OptionsMap.TARGET_ALARMS,
            OptionsMap.TARGET_WORKFLOWS, OptionsMap.TARGET_CHECKIN, OptionsMap.TARGET_RULES, OptionsMap.TARGET_FOLLOWUPS,
            OptionsMap.TARGET_APPROVAL_INBOX, OptionsMap.TARGET_TASKS, OptionsMap.TARGET_SHARED_PAGES, OptionsMap.TARGET_SKILLS
        )
        val out = mutableListOf<CommandPaletteEntry>()
        for (area in OptionsMap.AREAS) {
            out.add(CommandPaletteEntry("area:${area.key}", area.title, CommandPaletteRules.SECTION_SCREENS))
            for (row in OptionsMap.rows(area.key)) {
                if (row.target in handled) out.add(CommandPaletteEntry("screen:${row.target}", row.title, area.title))
            }
        }
        for (row in OptionsMap.SETTINGS_ROWS) {
            if (row.target in handled) out.add(CommandPaletteEntry("screen:${row.target}", row.title, OptionsMap.area(OptionsMap.AREA_SETTINGS)?.title ?: "Settings"))
        }
        // Marketplace is a real screen on the phone even though it lives under Bots.
        out.add(CommandPaletteEntry("screen:marketplace", "Marketplace", "Bots"))
        return out
    }

    private fun paletteItems(): List<CommandPaletteEntry> {
        val ab = store.isIncognito()
        val bots = if (ab) emptyList() else try { db.bots() } catch (e: Exception) { emptyList() }
        val sessions = if (ab) emptyList() else try { db.sessionsInChannel(activeChannelId, false) } catch (e: Exception) { emptyList() }
        val skills = if (ab) emptyList() else try { db.allSkills() } catch (e: Exception) { emptyList() }
        val teams = if (ab) emptyList() else try { db.teams() } catch (e: Exception) { emptyList() }
        val channels = if (ab) emptyList() else try { db.channels() } catch (e: Exception) { emptyList() }
        return CommandPaletteRules.buildItems(bots, sessions, skills, teams, paletteScreens(), ab, channels)
    }

    private fun openPalette() {
        closePalette()
        closeSideMenu()
        try {
            currentFocus?.clearFocus()
            val imm = getSystemService(Context.INPUT_METHOD_SERVICE) as? android.view.inputmethod.InputMethodManager
            imm?.hideSoftInputFromWindow(root.windowToken, 0)
        } catch (e: Exception) { }
        val d = resources.displayMetrics.density
        fun dpi(v: Int) = (v * d).toInt()
        val cream = 0xFFFFF7E6.toInt()
        val navy = 0xFF1F2A44.toInt()
        val rowFill = 0xFFFFFDF7.toInt()
        val badgeFill = 0xFFF1E2BF.toInt()
        val overlay = FrameLayout(this).apply {
            setBackgroundColor(0x99000000.toInt())
            isClickable = true
            contentDescription = "Command palette"
        }
        val card = LinearLayout(this).apply {
            orientation = LinearLayout.VERTICAL
            background = Ui.gradient(d, cream, cream, navy, 2f, 18f)
            setPadding(dpi(12), dpi(10), dpi(12), dpi(10))
        }
        val header = LinearLayout(this).apply {
            orientation = LinearLayout.HORIZONTAL
            gravity = Gravity.CENTER_VERTICAL
        }
        header.addView(TextView(this).apply {
            text = "Jump to..."
            textSize = 17f
            setTypeface(typeface, Typeface.BOLD)
            setTextColor(navy)
        }, LinearLayout.LayoutParams(0, ViewGroup.LayoutParams.WRAP_CONTENT, 1f))
        val close = ImageButton(this).apply {
            setImageResource(R.drawable.ic_close)
            contentDescription = "Close command palette"
            background = null
            imageTintList = ColorStateList.valueOf(navy)
            setOnClickListener { closePalette() }
        }
        header.addView(close, LinearLayout.LayoutParams(dpi(44), dpi(44)))
        card.addView(header)

        val search = object : EditText(this) {
            override fun onKeyPreIme(keyCode: Int, event: android.view.KeyEvent?): Boolean {
                // Hardware Back closes the palette even while the keyboard is open.
                if (keyCode == android.view.KeyEvent.KEYCODE_BACK && event?.action == android.view.KeyEvent.ACTION_UP && paletteOverlay != null) {
                    closePalette()
                    return true
                }
                return super.onKeyPreIme(keyCode, event)
            }
        }.apply {
            hint = "Find bots, chats, screens or actions"
            textSize = 15f
            setTextColor(navy)
            setHintTextColor(Ui.withAlpha(navy, 0.55f))
            setSingleLine(true)
            imeOptions = EditorInfo.IME_ACTION_SEARCH
            background = Ui.gradient(d, 0xFFFFFFFF.toInt(), 0xFFFFFFFF.toInt(), navy, 1.5f, 12f)
            setPadding(dpi(12), dpi(10), dpi(12), dpi(10))
        }
        card.addView(search, LinearLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.WRAP_CONTENT).apply { topMargin = dpi(8) })

        val scroll = ScrollView(this).apply {
            isFillViewport = true
            clipToPadding = false
            isVerticalScrollBarEnabled = true
        }
        val list = LinearLayout(this).apply { orientation = LinearLayout.VERTICAL; setPadding(0, dpi(6), 0, 0) }
        scroll.addView(list, ViewGroup.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.WRAP_CONTENT))
        card.addView(scroll, LinearLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, 0).apply { weight = 1f })

        fun refresh() {
            list.removeAllViews()
            val items = paletteItems()
            val recents = CommandPaletteRules.validRecents(paletteRecents(), items, store.isIncognito())
            val shown = CommandPaletteRules.search(items, search.text.toString(), recents, 60)
            if (shown.isEmpty()) {
                list.addView(TextView(this).apply {
                    text = "Nothing matches. Try a bot, chat, screen or action."
                    textSize = 14f
                    setTextColor(Ui.withAlpha(navy, 0.7f))
                    setPadding(dpi(8), dpi(14), dpi(8), dpi(14))
                })
                return
            }
            for (entry in shown) {
                val row = LinearLayout(this).apply {
                    orientation = LinearLayout.HORIZONTAL
                    gravity = Gravity.CENTER_VERTICAL
                    minimumHeight = dpi(56)
                    setPadding(dpi(10), dpi(6), dpi(10), dpi(6))
                    background = Ui.gradient(d, rowFill, rowFill, 0xFFD8CCB2.toInt(), 1f, 12f)
                    isClickable = true
                    contentDescription = "${entry.title}, ${entry.section}"
                    setOnClickListener {
                        savePaletteRecents(CommandPaletteRules.recordRecent(recents, entry.id, 12))
                        openPaletteEntry(entry)
                    }
                }
                row.addView(TextView(this).apply {
                    text = entry.title
                    textSize = 15f
                    setTypeface(typeface, Typeface.BOLD)
                    setTextColor(navy)
                    maxLines = 1
                    ellipsize = android.text.TextUtils.TruncateAt.END
                }, LinearLayout.LayoutParams(0, ViewGroup.LayoutParams.WRAP_CONTENT, 1f))
                row.addView(TextView(this).apply {
                    text = entry.section
                    textSize = 11.5f
                    setTypeface(typeface, Typeface.BOLD)
                    setTextColor(navy)
                    maxLines = 1
                    gravity = Gravity.CENTER
                    setPadding(dpi(7), dpi(3), dpi(7), dpi(3))
                    background = Ui.rounded(d, badgeFill, navy, 1f, 10f)
                }, LinearLayout.LayoutParams(ViewGroup.LayoutParams.WRAP_CONTENT, ViewGroup.LayoutParams.WRAP_CONTENT).apply { marginStart = dpi(8) })
                list.addView(row, LinearLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.WRAP_CONTENT).apply { bottomMargin = dpi(6) })
            }
        }
        search.addTextChangedListener(object : android.text.TextWatcher {
            override fun beforeTextChanged(s: CharSequence?, start: Int, count: Int, after: Int) {}
            override fun onTextChanged(s: CharSequence?, start: Int, before: Int, count: Int) {}
            override fun afterTextChanged(s: android.text.Editable?) {
                refresh()
                scroll.scrollTo(0, 0)
            }
        })
        refresh()

        overlay.addView(card, FrameLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.MATCH_PARENT))
        ViewCompat.setOnApplyWindowInsetsListener(overlay) { v, insets ->
            val bars = insets.getInsets(WindowInsetsCompat.Type.systemBars() or WindowInsetsCompat.Type.displayCutout())
            val ime = insets.getInsets(WindowInsetsCompat.Type.ime())
            v.setPadding(bars.left + dpi(8), bars.top + dpi(8), bars.right + dpi(8), maxOf(bars.bottom, ime.bottom) + dpi(8))
            insets
        }
        root.addView(overlay, FrameLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.MATCH_PARENT))
        paletteOverlay = overlay
        ViewCompat.requestApplyInsets(overlay)
        search.requestFocus()
        mainHandler.postDelayed({
            try {
                val imm = getSystemService(Context.INPUT_METHOD_SERVICE) as? android.view.inputmethod.InputMethodManager
                imm?.showSoftInput(search, android.view.inputmethod.InputMethodManager.SHOW_IMPLICIT)
            } catch (e: Exception) { }
        }, 180)
    }

    private fun closePalette() {
        paletteOverlay?.let { root.removeView(it) }
        paletteOverlay = null
        try {
            val imm = getSystemService(Context.INPUT_METHOD_SERVICE) as? android.view.inputmethod.InputMethodManager
            imm?.hideSoftInputFromWindow(root.windowToken, 0)
        } catch (e: Exception) { }
    }

    private fun paletteLaunch(target: Class<*>, configure: (Intent) -> Unit = {}) {
        internalNavigation = true
        val i = Intent(this, target).putExtra("mode", store.mode.name)
        configure(i)
        startActivity(i)
    }

    private fun openPaletteEntry(entry: CommandPaletteEntry) {
        if (CommandPaletteRules.isVaultRoute(entry.id) && store.isIncognito()) return
        closePalette()
        val id = entry.id
        when {
            id.startsWith("channel:") -> {
                if (store.isIncognito()) return
                val chId = ChannelRules.idFromEntry(id) ?: return
                switchChannel(chId)
            }
            id.startsWith("bot:") -> {
                if (store.isIncognito()) return
                val botId = id.removePrefix("bot:").toLongOrNull() ?: return
                switchBotFromMenu(botId)
            }
            id.startsWith("chat:") -> {
                if (store.isIncognito()) return
                val parts = id.split(":")
                val botId = parts.getOrNull(1)?.toLongOrNull() ?: return
                val sessionId = parts.getOrNull(2)?.toLongOrNull() ?: return
                openSessionFromMenu(botId, sessionId)
            }
            id.startsWith("team:") -> {
                if (store.isIncognito()) return
                val teamId = id.removePrefix("team:").toLongOrNull() ?: return
                paletteLaunch(TeamChatActivity::class.java) { it.putExtra("team_id", teamId) }
            }
            id.startsWith("skill:") -> {
                if (store.isIncognito()) return
                val botId = id.split(":").getOrNull(1)?.toLongOrNull() ?: return
                paletteLaunch(SkillsActivity::class.java) { it.putExtra("bot_id", botId) }
            }
            id.startsWith("action:") -> performPaletteAction(id)
            id.startsWith("screen:") -> openPaletteScreen(id.removePrefix("screen:"))
            id.startsWith("area:") -> openMenuActivity(OptionsActivity::class.java, area = id.removePrefix("area:"))
        }
    }

    private fun performPaletteAction(id: String) {
        when (id) {
            CommandPaletteRules.ACT_NEW_CHAT -> startNewChat()
            CommandPaletteRules.ACT_START_JOB -> mainHandler.postDelayed({
                input.requestFocus()
                try {
                    val imm = getSystemService(Context.INPUT_METHOD_SERVICE) as? android.view.inputmethod.InputMethodManager
                    imm?.showSoftInput(input, android.view.inputmethod.InputMethodManager.SHOW_IMPLICIT)
                } catch (e: Exception) { }
            }, 220)
            CommandPaletteRules.ACT_NEW_BOT -> if (!store.isIncognito()) openMenuActivity(BotsActivity::class.java, newBot = true)
            CommandPaletteRules.ACT_APPROVALS -> paletteLaunch(ApprovalInboxActivity::class.java)
            CommandPaletteRules.ACT_VAULT -> if (!store.isIncognito()) paletteLaunch(VaultActivity::class.java)
            CommandPaletteRules.ACT_ALARMS -> paletteLaunch(AlarmsActivity::class.java)
            CommandPaletteRules.ACT_LIBRARY -> paletteLaunch(LibraryActivity::class.java)
            CommandPaletteRules.ACT_MARKETPLACE -> paletteLaunch(MarketplaceActivity::class.java)
            CommandPaletteRules.ACT_TOGGLE_MODE -> requestMode(if (store.mode == Mode.ABLITERATED) Mode.NORMAL else Mode.ABLITERATED)
        }
    }

    /** Same real activity paths as OptionsActivity, plus the phone Marketplace screen. */
    private fun openPaletteScreen(target: String) {
        if (target == OptionsMap.TARGET_VAULT && store.isIncognito()) return
        when (target) {
            OptionsMap.TARGET_BOTS -> paletteLaunch(BotsActivity::class.java)
            OptionsMap.TARGET_NEW_BOT -> paletteLaunch(BotsActivity::class.java) { it.putExtra("new_bot", true) }
            OptionsMap.TARGET_MEMORY -> paletteLaunch(MemoryActivity::class.java)
            OptionsMap.TARGET_CHAT -> { /* already on the chat screen */ }
            OptionsMap.TARGET_GROUP_CHATS -> paletteLaunch(BotsActivity::class.java)
            OptionsMap.TARGET_TEAMS -> paletteLaunch(TeamsActivity::class.java)
            OptionsMap.TARGET_MODELS -> paletteLaunch(ModelsActivity::class.java)
            OptionsMap.TARGET_ADD_PROVIDER -> paletteLaunch(ProviderFormActivity::class.java)
            OptionsMap.TARGET_SETTINGS_AI, OptionsMap.TARGET_SETTINGS_APP, OptionsMap.TARGET_SYNC -> paletteLaunch(SettingsActivity::class.java)
            OptionsMap.TARGET_MACHINES -> paletteLaunch(MachinesActivity::class.java)
            OptionsMap.TARGET_VAULT -> paletteLaunch(VaultActivity::class.java)
            OptionsMap.TARGET_BOOKINGS -> paletteLaunch(BookingsActivity::class.java)
            OptionsMap.TARGET_PAYMENTS -> paletteLaunch(PaymentsActivity::class.java)
            OptionsMap.TARGET_MY_DETAILS -> paletteLaunch(MyDetailsActivity::class.java)
            OptionsMap.TARGET_PAYMENT_CARD -> paletteLaunch(PaymentCardActivity::class.java)
            OptionsMap.TARGET_MY_EMAIL -> paletteLaunch(MyEmailActivity::class.java)
            OptionsMap.TARGET_LIBRARY -> paletteLaunch(LibraryActivity::class.java)
            OptionsMap.TARGET_FILES -> paletteLaunch(FilesActivity::class.java)
            OptionsMap.TARGET_WORKSHOP -> paletteLaunch(LrwActivity::class.java)
            OptionsMap.TARGET_DASHBOARD -> paletteLaunch(DashboardActivity::class.java)
            OptionsMap.TARGET_WEEK -> paletteLaunch(LrwWeekActivity::class.java)
            OptionsMap.TARGET_REPORT -> paletteLaunch(LrwReportActivity::class.java)
            OptionsMap.TARGET_LAPTOP -> paletteLaunch(LaptopActivity::class.java)
            OptionsMap.TARGET_CONNECTORS -> paletteLaunch(ConnectorsActivity::class.java)
            OptionsMap.TARGET_CLOUD -> paletteLaunch(CloudActivity::class.java)
            OptionsMap.TARGET_TOOLS -> paletteLaunch(ToolsActivity::class.java)
            OptionsMap.TARGET_ROUTINES -> paletteLaunch(RoutineActivity::class.java)
            OptionsMap.TARGET_SCHEDULED -> paletteLaunch(ScheduledActivity::class.java)
            OptionsMap.TARGET_TRIGGERS -> paletteLaunch(TriggersActivity::class.java)
            OptionsMap.TARGET_ALARMS -> paletteLaunch(AlarmsActivity::class.java)
            OptionsMap.TARGET_WORKFLOWS -> paletteLaunch(WorkflowsActivity::class.java)
            OptionsMap.TARGET_CHECKIN, OptionsMap.TARGET_RULES -> paletteLaunch(RulesActivity::class.java)
            OptionsMap.TARGET_FOLLOWUPS -> paletteLaunch(FollowUpsActivity::class.java)
            OptionsMap.TARGET_APPROVAL_INBOX -> paletteLaunch(ApprovalInboxActivity::class.java)
            OptionsMap.TARGET_TASKS -> paletteLaunch(TasksActivity::class.java)
            OptionsMap.TARGET_SHARED_PAGES -> paletteLaunch(SharedPagesActivity::class.java)
            OptionsMap.TARGET_SKILLS -> paletteLaunch(SkillsActivity::class.java) { it.putExtra("bot_id", BotRules.ROOK_ID) }
            "marketplace" -> paletteLaunch(MarketplaceActivity::class.java)
            else -> Toast.makeText(this, "Nothing to open here.", Toast.LENGTH_SHORT).show()
        }
    }

    /** Opens a screen from the side menu and closes the menu first. */
    private fun openMenuActivity(target: Class<out Activity>, newBot: Boolean = false, area: String = "") {
        closeSideMenu()
        internalNavigation = true
        val intent = Intent(this, target).putExtra("mode", store.mode.name)
        if (newBot) intent.putExtra("new_bot", true)
        if (area.isNotBlank()) intent.putExtra("area", area)
        startActivity(intent)
    }

    /** Tapping a hand-off line opens that bot's own chat. If a job is running, opens when it finishes. */
    private fun openHandoffChat(botId: Long) {
        if (store.isIncognito()) return
        val target = db.bot(botId)
        if (target == null || target.archived) {
            Toast.makeText(this, "That bot is not active any more.", Toast.LENGTH_SHORT).show()
            return
        }
        if (busy) {
            pendingHandoffBotId = botId
            Toast.makeText(this, "Will open ${target.name}'s chat when this job finishes.", Toast.LENGTH_SHORT).show()
            return
        }
        switchBotFromMenu(botId)
    }

    /** Live hand-off line in the caller's chat: running first, then done, timeout or failed. */
    private fun handleDelegationRecord(activeMode: Mode, expectedCallerId: Long, rec: SyncRecord) {
        if (activeMode != Mode.NORMAL || store.mode != activeMode || store.isIncognito()) return
        val v = DelegationRules.parseRecord(rec) ?: return
        if (v.callerBotId != expectedCallerId) return
        runOnUiThread {
            if (store.mode != activeMode || store.isIncognito() || activeBot.id != expectedCallerId) return@runOnUiThread
            val idx = store.items().indexOfFirst { it is UiItem.Handoff && it.pieceId == v.pieceId }
            val item = UiItem.Handoff(v.pieceId, v.callerBotId, v.targetBotId, v.targetName, v.task, v.status)
            if (idx >= 0) {
                store.items()[idx] = item
                adapter.notifyItemChanged(idx)
            } else {
                store.items().add(item)
                notifyAndScroll()
            }
        }
    }

    /** Tapping a bot contact or a past chat opens that bot's chat in Normal mode. */
    private fun switchBotFromMenu(botId: Long) {
        closeSideMenu()
        if (store.isIncognito()) return
        if (busy) {
            Toast.makeText(this, "Wait for the current task to finish first.", Toast.LENGTH_SHORT).show()
            return
        }
        if (botId == activeBot.id) {
            scrollToBottom()
            return
        }
        BotPrefs.setActive(this, botId)
        syncActiveBot()
        applyMode(animate = false)
        refreshOpenTasks()
    }

    // ---- Piece 85: channels ----
    private fun activeChannel(): Channel = runCatching { db.channel(activeChannelId) }.getOrNull() ?: Channel(ChannelRules.DEFAULT_ID, ChannelRules.DEFAULT_NAME)

    private fun updateChannelButton() {
        if (!::channelButton.isInitialized) return
        val p = Palettes.forMode(store.mode)
        val d = resources.displayMetrics.density
        if (store.isIncognito()) {
            channelButton.text = "Channels off"
            channelButton.background = Ui.rounded(d, p.cardTop, p.cardStroke, 1f, 10f)
            channelButton.setTextColor(p.textPrimary)
            channelButton.contentDescription = ChannelRules.ABL_OFF
        } else {
            val ch = activeChannel()
            channelButton.text = ch.name + " \u25be"
            channelButton.background = Ui.gradient(d, 0xFFFFF7E6.toInt(), 0xFFFFF7E6.toInt(), 0xFF1F2A44.toInt(), 1f, 10f)
            channelButton.setTextColor(0xFF1F2A44.toInt())
            channelButton.contentDescription = "Channel: ${ch.name}. ${ChannelRules.VISIBILITY_LINE}"
        }
    }

    private fun switchChannel(id: Long) {
        if (store.isIncognito()) {
            Toast.makeText(this, ChannelRules.ABL_OFF, Toast.LENGTH_SHORT).show()
            return
        }
        if (busy) {
            Toast.makeText(this, "Wait for the current task to finish first.", Toast.LENGTH_SHORT).show()
            return
        }
        val ch = runCatching { db.channel(id) }.getOrNull() ?: return
        val now = System.currentTimeMillis()
        closeInChatBrowser()
        db.touchChannel(id, now)
        activeChannelId = id
        ChannelPrefs.set(this, id)
        memory.activeChannelId = id
        alarmEngine.activeChannelId = id
        memory.activeSessionId = try { db.ensureSessionInChannel(activeBot.id, id, now) } catch (e: Exception) { 0L }
        closeSideMenu()
        loadActiveChat()
        adapter.bind(store.items())
        refreshOpenTasks()
        updateBotTitle()
        updateAlarmBanner()
        Toast.makeText(this, "Switched to ${ch.name}. ${ChannelRules.VISIBILITY_LINE}", Toast.LENGTH_LONG).show()
    }

    private fun channelEditDialog(existing: Channel?) {
        if (store.isIncognito()) return
        val d = resources.displayMetrics.density
        fun dpi(v: Int) = (v * d).toInt()
        val navy = 0xFF1F2A44.toInt()
        val box = LinearLayout(this).apply { orientation = LinearLayout.VERTICAL; setPadding(dpi(20), dpi(8), dpi(20), 0) }
        box.addView(TextView(this).apply { text = "Channel name"; textSize = 12.5f; setTextColor(0xFF5B6478.toInt()) })
        val name = EditText(this).apply {
            hint = "Rook build"
            setText(existing?.name ?: "")
            isSingleLine = true
            textSize = 15f
            setTextColor(navy)
        }
        box.addView(name)
        box.addView(TextView(this).apply { text = "About this channel (the bot sees this in every chat here)"; textSize = 12.5f; setTextColor(0xFF5B6478.toInt()); setPadding(0, dpi(10), 0, 0) })
        val about = EditText(this).apply {
            hint = "Short notes for the bot about this subject"
            setText(existing?.instructions ?: "")
            textSize = 15f
            minLines = 3
            maxLines = 6
            setTextColor(navy)
        }
        box.addView(about)
        val notice = TextView(this).apply {
            text = if (existing == null) ChannelRules.SYNC_NOTE else "Chats, memory, drafted cards, follow-ups, alarms and scheduled runs in this channel never show in another channel."
            textSize = 12f; setTextColor(0xFF5B6478.toInt()); setPadding(0, dpi(10), 0, 0)
        }
        box.addView(notice)
        val dlg = android.app.AlertDialog.Builder(this)
            .setTitle(if (existing == null) "New channel" else "Edit channel")
            .setView(box)
            .setPositiveButton("Save", null)
            .setNegativeButton("Cancel", null)
            .show()
        dlg.getButton(android.app.AlertDialog.BUTTON_POSITIVE).setOnClickListener {
            val rawName = name.text.toString()
            val all = runCatching { db.channels() }.getOrDefault(emptyList())
            val err = ChannelRules.validateName(rawName, all, existing?.id ?: -1L)
            if (err.isNotEmpty()) { name.error = err; return@setOnClickListener }
            val now = System.currentTimeMillis()
            if (existing == null) {
                val id = runCatching { db.createChannel(ChannelRules.cleanName(rawName), about.text.toString(), now) }.getOrDefault(ChannelRules.DEFAULT_ID)
                dlg.dismiss()
                if (id > 0L) switchChannel(id)
            } else {
                runCatching { db.updateChannel(existing.id, ChannelRules.cleanName(rawName), about.text.toString(), now) }
                dlg.dismiss()
                updateChannelButton()
                if (existing.id == activeChannelId) {
                    Toast.makeText(this, "Saved. The bot now sees: ${ChannelRules.aboutLine(activeChannel().copy(name = ChannelRules.cleanName(rawName), instructions = about.text.toString()))}", Toast.LENGTH_LONG).show()
                }
            }
        }
    }

    private fun openChannelsDialog() {
        if (store.isIncognito()) {
            Ui.bottomSheet(this, Palettes.forMode(store.mode), "Channels are off", ChannelRules.ABL_OFF + " Nothing is read or written in Abliterated mode.", "Got it")
            return
        }
        val d = resources.displayMetrics.density
        fun dpi(v: Int) = (v * d).toInt()
        val cream = 0xFFFFF7E6.toInt()
        val navy = 0xFF1F2A44.toInt()
        val rowFill = 0xFFFFFDF7.toInt()
        val badgeFill = 0xFFF1E2BF.toInt()
        val dlg = Dialog(this)
        val outer = FrameLayout(this).apply { setPadding(dpi(12), dpi(12), dpi(12), dpi(12)) }
        val card = LinearLayout(this).apply {
            orientation = LinearLayout.VERTICAL
            background = Ui.gradient(d, cream, cream, navy, 2f, 18f)
            setPadding(dpi(12), dpi(10), dpi(12), dpi(10))
        }
        val header = LinearLayout(this).apply { orientation = LinearLayout.HORIZONTAL; gravity = Gravity.CENTER_VERTICAL }
        header.addView(TextView(this).apply {
            text = "Channels"; textSize = 18f; setTypeface(typeface, Typeface.BOLD); setTextColor(navy)
        }, LinearLayout.LayoutParams(0, ViewGroup.LayoutParams.WRAP_CONTENT, 1f))
        val close = TextView(this).apply {
            text = "Close"; textSize = 14f; setTypeface(typeface, Typeface.BOLD); setTextColor(navy)
            setPadding(dpi(10), dpi(8), dpi(4), dpi(8)); isClickable = true
            contentDescription = "Close channels"
            setOnClickListener { dlg.dismiss() }
        }
        header.addView(close)
        card.addView(header)
        val ch = activeChannel()
        card.addView(TextView(this).apply {
            text = "Active: ${ch.name}. ${ChannelRules.VISIBILITY_LINE}"
            textSize = 12.5f; setTextColor(0xFF3A4660.toInt()); setPadding(0, dpi(2), 0, dpi(8))
            tag = "channels_visibility"
        })
        val scroll = ScrollView(this).apply { isVerticalScrollBarEnabled = true; clipToPadding = false }
        val list = LinearLayout(this).apply { orientation = LinearLayout.VERTICAL }
        scroll.addView(list, ViewGroup.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.WRAP_CONTENT))
        val all = runCatching { db.channels() }.getOrDefault(emptyList())
        for (item in ChannelRules.recentFirst(all)) {
            val row = LinearLayout(this).apply {
                orientation = LinearLayout.VERTICAL
                setPadding(dpi(10), dpi(9), dpi(10), dpi(9))
                background = Ui.gradient(d, rowFill, rowFill, navy, 1.25f, 12f)
                isClickable = true
                tag = "channel_row_${item.id}"
                contentDescription = "Channel ${item.name}"
                setOnClickListener { dlg.dismiss(); if (item.id != activeChannelId) switchChannel(item.id) else updateChannelButton() }
            }
            val top = LinearLayout(this).apply { orientation = LinearLayout.HORIZONTAL; gravity = Gravity.CENTER_VERTICAL }
            top.addView(TextView(this).apply {
                text = item.name; textSize = 15.5f; setTypeface(typeface, Typeface.BOLD); setTextColor(navy)
                maxLines = 1; ellipsize = android.text.TextUtils.TruncateAt.END
            }, LinearLayout.LayoutParams(0, ViewGroup.LayoutParams.WRAP_CONTENT, 1f))
            val badge = if (item.id == activeChannelId) "Active" else if (item.lastUsedAt > 0L) "Recent" else ""
            if (badge.isNotEmpty()) {
                top.addView(TextView(this).apply {
                    text = badge; textSize = 11f; setTypeface(typeface, Typeface.BOLD); setTextColor(navy)
                    setPadding(dpi(7), dpi(2), dpi(7), dpi(2))
                    background = Ui.rounded(d, badgeFill, navy, 1f, 10f)
                }, LinearLayout.LayoutParams(ViewGroup.LayoutParams.WRAP_CONTENT, ViewGroup.LayoutParams.WRAP_CONTENT).apply { marginStart = dpi(6) })
            }
            row.addView(top)
            row.addView(TextView(this).apply {
                text = ChannelRules.aboutLine(item)
                textSize = 12.5f; setTextColor(0xFF3A4660.toInt()); maxLines = 2; ellipsize = android.text.TextUtils.TruncateAt.END
                setPadding(0, dpi(3), 0, 0)
            })
            list.addView(row, LinearLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.WRAP_CONTENT).apply { bottomMargin = dpi(7) })
        }
        card.addView(scroll, LinearLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, 0).apply { weight = 1f; height = dpi(300) })
        val actions = LinearLayout(this).apply { orientation = LinearLayout.HORIZONTAL; gravity = Gravity.CENTER_VERTICAL; setPadding(0, dpi(8), 0, 0) }
        fun actionButton(label: String, tag: String, click: () -> Unit): TextView = TextView(this).apply {
            text = label; textSize = 13.5f; setTypeface(typeface, Typeface.BOLD); setTextColor(navy)
            gravity = Gravity.CENTER; setPadding(dpi(10), dpi(10), dpi(10), dpi(10))
            background = Ui.gradient(d, badgeFill, badgeFill, navy, 1.25f, 12f)
            isClickable = true; this.tag = tag; contentDescription = label
            setOnClickListener { click() }
        }
        val newBtn = actionButton("New channel", "channel_new") { dlg.dismiss(); channelEditDialog(null) }
        val editBtn = actionButton("About this channel", "channel_edit") { dlg.dismiss(); channelEditDialog(activeChannel()) }
        actions.addView(newBtn, LinearLayout.LayoutParams(0, ViewGroup.LayoutParams.WRAP_CONTENT, 1f).apply { marginEnd = dpi(4) })
        actions.addView(editBtn, LinearLayout.LayoutParams(0, ViewGroup.LayoutParams.WRAP_CONTENT, 1f).apply { marginStart = dpi(4) })
        card.addView(actions)
        outer.addView(card, FrameLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.WRAP_CONTENT))
        dlg.setContentView(outer)
        dlg.window?.setBackgroundDrawable(android.graphics.drawable.ColorDrawable(0x99000000.toInt()))
        dlg.show()
        dlg.window?.setLayout(ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.WRAP_CONTENT)
    }

    /** Bottom bar New chat: fresh chat for the active bot. Saved past chats are kept. */
    private fun startNewChat() {
        if (busy) {
            Toast.makeText(this, "Wait for the current task to finish first.", Toast.LENGTH_SHORT).show()
            return
        }
        if (store.isIncognito()) {
            restartAbliteratedChat()
            return
        }
        closeInChatBrowser()
        memory.newSession()
        store.history().clear()
        store.items().clear()
        val hi = if (activeBot.id == BotRules.ROOK_ID) greeting
        else "Hi Corbin. I'm ${activeBot.name}." + if (activeBot.job.isNotBlank()) " ${activeBot.job}" else ""
        store.items().add(UiItem.Welcome(hi))
        loggedMessageCount = 0
        currentStepIndex = -1
        cloudStepIndex = -1
        updateBotTitle()
        adapter.notifyDataSetChanged()
        refreshOpenTasks()
        scrollToBottom()
    }

    private fun activeBotNow(): Bot = BotRules.resolveActive(db.bots(), BotPrefs.active(this))

    private fun openSessionFromMenu(botId: Long, sessionId: Long) {
        closeSideMenu()
        if (store.isIncognito()) return
        if (busy) {
            Toast.makeText(this, "Wait for the current task to finish first.", Toast.LENGTH_SHORT).show()
            return
        }
        if (botId != activeBot.id) {
            BotPrefs.setActive(this, botId)
            activeBot = activeBotNow()
            memory = MemoryService(db, incognito = { store.isIncognito() }, botId = activeBot.id, channelId = activeChannelId)
        }
        if (runCatching { db.session(sessionId)?.channelId }.getOrNull() != activeChannelId) return
        memory.openSession(sessionId)
        loadActiveChat()
        adapter.notifyDataSetChanged()
        refreshOpenTasks()
        updateBotTitle()
    }

    private fun showSessionMenu(botId: Long, s: ChatSession) {
        val bot = db.bot(botId) ?: return
        val options = arrayOf("Rename", if (s.pinned) "Unpin" else "Pin", if (s.hidden) "Unhide" else "Hide", "Delete")
        android.app.AlertDialog.Builder(this)
            .setTitle(s.title.ifBlank { "New chat" })
            .setItems(options) { _, which ->
                when (which) {
                    0 -> openRenameDialog(s)
                    1 -> { db.pinSession(s.id, !s.pinned, System.currentTimeMillis()); openChatsDialog() }
                    2 -> { db.hideSession(s.id, !s.hidden, System.currentTimeMillis()); openChatsDialog() }
                    3 -> {
                        android.app.AlertDialog.Builder(this)
                            .setTitle("Delete this chat?")
                            .setMessage("The messages in this chat go away. ${bot.name}'s memory (facts, tasks and skills) stays.")
                            .setPositiveButton("Delete") { _, _ ->
                                val wasActive = memory.activeSessionId == s.id
                                db.deleteSession(s.id)
                                if (wasActive) {
                                    memory.activeSessionId = 0L
                                    memory.activeSessionId = db.ensureSessionInChannel(activeBot.id, activeChannelId, System.currentTimeMillis())
                                    loadActiveChat()
                                    adapter.notifyDataSetChanged()
                                    updateBotTitle()
                                }
                                Toast.makeText(this, "Chat deleted. ${bot.name}'s memory stays.", Toast.LENGTH_SHORT).show()
                            }
                            .setNegativeButton("Cancel", null)
                            .show()
                    }
                }
            }
            .setNegativeButton("Close", null)
            .show()
    }

    private fun openRenameDialog(session: ChatSession) {
        val input = EditText(this).apply {
            setText(session.title)
            setSelection(text.length)
            isSingleLine = true
            textSize = 15f
        }
        android.app.AlertDialog.Builder(this)
            .setTitle("Rename chat")
            .setView(input)
            .setPositiveButton("Save") { _, _ ->
                val title = input.text.toString().trim().take(ChatOrgRules.MAX_TITLE)
                if (title.isNotEmpty()) {
                    db.renameSession(session.id, title, System.currentTimeMillis())
                    if (memory.activeSessionId == session.id) updateBotTitle()
                }
            }
            .setNegativeButton("Cancel", null)
            .show()
    }

    private fun openRenameSessionDialog() {
        val s = runCatching { memory.currentSession() }.getOrNull() ?: return
        openRenameDialog(s)
    }

    private fun openChatsDialog() {
        val sessions = runCatching { db.sessionsInChannel(activeChannelId, false) }.getOrDefault(emptyList())
        val ctx = this
        val list = LinearLayout(ctx).apply { orientation = LinearLayout.VERTICAL; setPadding(dp(16), dp(8), dp(16), dp(8)) }
        val now = System.currentTimeMillis()
        val scroll = ScrollView(ctx).apply { addView(list) }
        val grouped = ChatOrgRules.groupChats(sessions, now)
        if (grouped.isEmpty()) list.addView(TextView(ctx).apply { text = "No saved chats yet."; textSize = 14f; setPadding(dp(4), dp(12), dp(4), dp(12)); setTextColor(Palettes.forMode(store.mode).textSecondary) })
        for ((label, items) in grouped) {
            list.addView(TextView(ctx).apply { text = label; textSize = 12f; setTextColor(Palettes.forMode(store.mode).textSecondary); setPadding(dp(4), dp(10), dp(4), dp(4)) })
            for (s in items) {
                val bot = db.bot(s.botId) ?: continue
                val title = s.title.ifBlank { "New chat" }
                val last = s.lastLine.replace(Regex("\\s+"), " ").take(60)
                val time = ChatOrgRules.timeLabel(s.updatedAt.takeIf { it > 0 } ?: s.createdAt, now)
                val row = TextView(ctx).apply {
                    text = "${bot.name} · $title\n" + (if (s.unread > 0) "● " else "") + (if (last.isNotBlank()) last + " · " else "") + time
                    textSize = 14f
                    setTextColor(Palettes.forMode(store.mode).textPrimary)
                    setPadding(dp(8), dp(10), dp(8), dp(10))
                    isClickable = true
                    setOnClickListener { openSessionFromMenu(bot.id, s.id) }
                    setOnLongClickListener { showSessionMenu(bot.id, s); true }
                }
                list.addView(row, LinearLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.WRAP_CONTENT))
            }
        }
        android.app.AlertDialog.Builder(ctx)
            .setTitle("Chats")
            .setView(scroll)
            .setPositiveButton("New chat") { _, _ -> closeSideMenu(); startNewChat() }
            .setNegativeButton("Close", null)
            .show()
    }

    private fun openFindDialog() {
        if (store.isIncognito()) return
        closeSideMenu()
        val ctx = this
        val p = Palettes.forMode(store.mode)
        val input = EditText(ctx).apply { hint = "Find in this chat"; isSingleLine = true; textSize = 15f }
        val count = TextView(ctx).apply { text = "Type to find"; textSize = 12.5f; setTextColor(p.textSecondary); setPadding(0, dp(6), 0, 0) }
        val box = LinearLayout(ctx).apply { orientation = LinearLayout.VERTICAL; setPadding(dp(20), dp(8), dp(20), 0) }
        box.addView(input); box.addView(count)
        var matches: List<FindMatch> = emptyList()
        var index = -1
        fun jump() {
            val m = matches.getOrNull(index) ?: return
            val hist = store.history()
            val content = hist.getOrNull(m.messageIndex)?.content ?: return
            val items = store.items()
            val at = items.indexOfFirst { (it is UiItem.User && it.text == content) || (it is UiItem.Agent && it.text == content) }
            if (at >= 0) chatList.post { (chatList.layoutManager as? LinearLayoutManager)?.scrollToPositionWithOffset(at, 80) }
        }
        fun refresh() {
            val q = input.text.toString()
            adapter.findQuery = q
            matches = ChatOrgRules.findMatches(store.history(), q)
            index = if (matches.isEmpty()) -1 else 0
            count.text = if (q.isBlank()) "Type to find" else if (matches.isEmpty()) "No matches" else "1 of ${matches.size}"
            adapter.notifyDataSetChanged()
            jump()
        }
        input.addTextChangedListener(object : android.text.TextWatcher {
            override fun beforeTextChanged(s: CharSequence?, start: Int, count: Int, after: Int) {}
            override fun onTextChanged(s: CharSequence?, start: Int, before: Int, count: Int) {}
            override fun afterTextChanged(s: android.text.Editable?) { refresh() }
        })
        val dlg = android.app.AlertDialog.Builder(ctx)
            .setTitle("Find in chat")
            .setView(box)
            .setPositiveButton("Next") { _, _ -> if (matches.isNotEmpty()) { index = ChatOrgRules.stepMatch(matches, index, 1); count.text = "${index + 1} of ${matches.size}"; jump() } }
            .setNeutralButton("Up") { _, _ -> if (matches.isNotEmpty()) { index = ChatOrgRules.stepMatch(matches, index, -1); count.text = "${index + 1} of ${matches.size}"; jump() } }
            .setNegativeButton("Close") { _, _ -> adapter.findQuery = ""; adapter.notifyDataSetChanged() }
            .setOnDismissListener { adapter.findQuery = ""; adapter.notifyDataSetChanged() }
            .show()
        input.requestFocus()
    }

    private fun openTools() {
        internalNavigation = true
        startActivity(Intent(this, ToolsActivity::class.java).putExtra("mode", store.mode.name))
    }

    private fun openBots() {
        if (store.isIncognito()) {
            Ui.bottomSheet(
                this,
                Palettes.forMode(store.mode),
                "Abliterated mode belongs to the phone",
                "Bots, memory and skills are off in Abliterated mode, so nothing from this chat is saved to any bot. Switch to Normal to pick, create or edit a bot.",
                "Got it"
            )
            return
        }
        if (busy) {
            Toast.makeText(this, "Wait for the current task to finish first.", Toast.LENGTH_SHORT).show()
            return
        }
        internalNavigation = true
        startActivity(Intent(this, BotsActivity::class.java).putExtra("mode", store.mode.name))
    }

    /** Loads the active bot's history and welcome line. Never called in Abliterated mode. */
    private fun loadActiveChat() {
        closeInChatBrowser()
        val keepClockCards = store.items().filterIsInstance<UiItem.ClockCard>()
        store.history().clear()
        store.items().clear()
        if (!store.isIncognito() && memory.activeSessionId <= 0L) {
            try { memory.activeSessionId = db.ensureSessionInChannel(activeBot.id, activeChannelId, System.currentTimeMillis()) } catch (e: Exception) { }
        }
        if (!store.isIncognito() && memory.activeSessionId > 0L) { try { db.markSessionRead(memory.activeSessionId) } catch (e: Exception) { } }
        adapter.findQuery = ""
        val saved = memory.recentMessages(40)
        val draftCards = if (!store.isIncognito() && store.mode == Mode.NORMAL) {
            try { db.draftCardsFor(activeBot.id, memory.activeSessionId, activeChannelId) } catch (e: Exception) { emptyList() }
        } else emptyList()
        if (saved.isEmpty() && draftCards.isEmpty()) {
            val hi = if (activeBot.id == BotRules.ROOK_ID) greeting
            else "Hi Corbin. I'm ${activeBot.name}." + if (activeBot.job.isNotBlank()) " ${activeBot.job}" else ""
            store.items().add(UiItem.Welcome(hi))
        } else {
            for (m in saved) store.history().add(m)
            if (draftCards.isEmpty()) store.items().addAll(ChatDayRules.withHeaders(saved))
            else store.items().addAll(mergedChatItems(saved, draftCards))
        }
        if (!store.isIncognito()) {
            try {
                val rows = SyncManager.delegationRecords()
                    .mapNotNull { DelegationRules.parseRecord(it) }
                    .filter { it.callerBotId == activeBot.id }
                    .sortedBy { it.createdAt }
                for (v in rows) {
                    store.items().add(UiItem.Handoff(v.pieceId, v.callerBotId, v.targetBotId, v.targetName, v.task, v.status))
                }
            } catch (e: Exception) { }
            try {
                for (rec in approvalGate?.restoreWaiting().orEmpty()) {
                    if (rec.botId != activeBot.id) continue
                    val payload = rec.payload
                    val offer = if (store.isIncognito()) null else AlwaysAllowRules.offerFor(
                        ApprovalPayload.tool(payload), ApprovalPayload.action(payload),
                        ApprovalPayload.target(payload), ApprovalPayload.args(payload).toString()
                    )
                    store.items().add(
                        UiItem.Approval(
                            id = rec.id,
                            action = ApprovalPayload.action(payload),
                            target = ApprovalPayload.target(payload),
                            detail = ApprovalPayload.detail(payload),
                            status = "waiting",
                            payload = payload,
                            restored = true,
                            alwaysLine = if (offer != null) AlwaysAllowRules.cardLine(rec.botName, offer) else ""
                        )
                    )
                }
            } catch (e: Exception) { }
        }
        for (card in keepClockCards) store.items().add(card)
        refreshApprovalBadge()
        loggedMessageCount = store.history().size
        try { db.markRoutineRunsShownForBot(activeBot.id) } catch (e: Exception) { }
    }

    /** Picks up a bot switched or renamed in the Bots screen, and swaps chat + memory with no leakage. */
    private fun syncActiveBot() {
        db.bot(activeBot.id)?.let { activeBot = it }
        val wanted = BotRules.resolveActive(db.bots(), BotPrefs.active(this))
        if (wanted.id != activeBot.id && !busy && !store.isIncognito()) {
            activeBot = wanted
            memory = MemoryService(db, incognito = { store.isIncognito() }, botId = activeBot.id, channelId = activeChannelId)
            if (!store.isIncognito()) { try { memory.activeSessionId = db.ensureSessionInChannel(activeBot.id, activeChannelId, System.currentTimeMillis()) } catch (e: Exception) { } }
            loadActiveChat()
            adapter.bind(store.items())
            refreshOpenTasks()
        }
        updateBotTitle()
    }

    private fun updateModelText() {
        val tv = modelText ?: return
        tv.setTextColor(Palettes.forMode(store.mode).textSecondary)
        if (store.mode != Mode.NORMAL || store.isIncognito()) {
            tv.text = BotModelRules.ABLITERATED_LINE
        } else {
            tv.text = LastModelUsed.headerLine(this, activeBot.id, false)
        }
    }

    private fun updateBotTitle() {
        val sess = if (store.isIncognito()) null else runCatching { memory.currentSession() }.getOrNull()
        val suffix = if (sess != null && sess.title.isNotBlank() && sess.title != "New chat") " · ${sess.title}" else ""
        titleText.text = if (store.isIncognito()) "Rook" else activeBot.name + suffix
        updateChannelButton()
        updateModelText()
        if (::botAvatarText.isInitialized) {
            val p = Palettes.forMode(store.mode)
            val density = resources.displayMetrics.density
            val color = if (store.isIncognito()) p.accentTop else BotColors.of(activeBot.color)
            botAvatarText.text = BotPresenceRules.initials(if (store.isIncognito()) "Rook" else activeBot.name)
            botAvatarText.background = Ui.gradient(density, Ui.withAlpha(color, 1f), color, null, 0f, 11f)
        }
        if (::pausedBanner.isInitialized) {
            val show = !store.isIncognito() && activeBot.paused && !ModePrefs.isAbliterated(this)
            pausedBanner.visibility = if (show) View.VISIBLE else View.GONE
            if (show) {
                pausedText.text = BotPauseRules.CHAT_LINE
                pausedResume.text = BotPauseRules.RESUME
            }
        }
    }

    private fun copyBubbleText(text: String) {
        val cm = getSystemService(Context.CLIPBOARD_SERVICE) as? ClipboardManager
        if (cm == null || text.isBlank()) return
        cm.setPrimaryClip(ClipData.newPlainText("Rook", text))
        Toast.makeText(this, "Copied.", Toast.LENGTH_SHORT).show()
    }

    private fun shareBubbleText(text: String) {
        if (text.isBlank()) return
        try {
            if (store.isIncognito()) internalNavigation = true
            val send = Intent(Intent.ACTION_SEND).apply {
                type = "text/plain"
                putExtra(Intent.EXTRA_TEXT, text)
            }
            startActivity(Intent.createChooser(send, "Share"))
        } catch (e: Exception) {
            internalNavigation = false
            Toast.makeText(this, "Could not open the share sheet.", Toast.LENGTH_SHORT).show()
        }
    }

    /** Long-press menu Delete: removes that bubble (and its saved history line). */
    private fun deleteBubble(index: Int) {
        if (busy) {
            Toast.makeText(this, "Wait for the current task to finish first.", Toast.LENGTH_SHORT).show()
            return
        }
        val items = store.items()
        val item = items.getOrNull(index) ?: return
        items.removeAt(index)
        val h = store.history()
        if (item is UiItem.Agent) {
            val i = h.indexOfLast { it.role == "assistant" && (it.content == item.text || it.content.startsWith(item.text)) }
            if (i >= 0) h.removeAt(i)
        } else if (item is UiItem.User) {
            val i = h.indexOfLast { it.role == "user" && (it.content == item.text || it.content.startsWith(item.text)) }
            if (i >= 0) h.removeAt(i)
        }
        adapter.notifyDataSetChanged()
    }

    /** Long-press menu Retry on a bot bubble: sends the user message before it again. */
    private fun retryFrom(index: Int) {
        if (busy) {
            Toast.makeText(this, "Wait for the current task to finish first.", Toast.LENGTH_SHORT).show()
            return
        }
        val items = store.items()
        val clicked = items.getOrNull(index) as? UiItem.Agent ?: return
        if (clicked.retryRunId > 0L) {
            val old = db.run(clicked.retryRunId) ?: return
            items.removeAt(index)
            runStepIndex.clear()
            adapter.notifyDataSetChanged()
            startBackgroundRun(old.prompt, old.prompt, old.botId, old.botName)
            return
        }
        var u = index - 1
        while (u >= 0 && items[u] !is UiItem.User) u--
        if (u < 0) return
        val text = (items[u] as UiItem.User).text
        while (items.size > u) items.removeAt(items.size - 1)
        val h = store.history()
        val hi = h.indexOfLast { it.role == "user" && (it.content == text || it.content.startsWith(text)) }
        if (hi >= 0) while (h.size > hi) h.removeAt(h.size - 1)
        adapter.notifyDataSetChanged()
        sendInternal(inputText = text, attachments = emptyList(), defaultPrompt = text)
    }

    /** Removes the one-time green offer line after Save or No is tapped. */
    private fun dismissSkillOffer(index: Int) {
        val items = store.items()
        val item = items.getOrNull(index) as? UiItem.Agent ?: return
        if (item.offerSkill) {
            items[index] = item.copy(offerSkill = false)
            adapter.notifyItemChanged(index)
        }
    }

    /** Clears any green offer line once the skill has been saved, so a saved turn never offers again. */
    private fun clearSkillOffers() {
        val items = store.items()
        for (i in items.indices) {
            val it = items[i]
            if (it is UiItem.Agent && it.offerSkill) {
                items[i] = it.copy(offerSkill = false)
                adapter.notifyItemChanged(i)
            }
        }
    }

    /** Opens the short Save as skill sheet from the long-press menu or the green offer line. */
    private fun saveSkillFromDraft(draft: SkillDraft) {
        if (!BubbleRules.canSaveSkill(store.mode == Mode.NORMAL) || store.isIncognito()) {
            Toast.makeText(this, "Skills are off in Abliterated mode. Nothing is saved.", Toast.LENGTH_SHORT).show()
            return
        }
        SkillDialog.show(this, Palettes.forMode(store.mode), draft, activeBot.name) { name, steps ->
            val err = SkillRules.validate(name, "", steps, db.skills(activeBot.id))
            if (err != null) "Error: $err"
            else {
                db.addSkill(activeBot.id, name.trim(), "", steps.trim(), System.currentTimeMillis())
                clearSkillOffers()
                SyncHooks.saved()
                Toast.makeText(this, "Saved skill \"${name.trim()}\" for ${activeBot.name}.", Toast.LENGTH_SHORT).show()
                "Saved"
            }
        }
    }

    private fun openScheduled() {
        internalNavigation = true
        startActivity(Intent(this, ScheduledActivity::class.java).putExtra("mode", store.mode.name))
    }

    private fun openFiles() {
        internalNavigation = true
        startActivity(Intent(this, FilesActivity::class.java).putExtra("mode", store.mode.name))
    }

    /** Adds a real Open/Share card for a file just made by make_file. */

    private fun openVideoSettings() {
        try {
            startActivity(Intent(this, SettingsActivity::class.java).putExtra("mode", store.mode.name).putExtra("focus_video", true))
        } catch (e: Exception) { Toast.makeText(this, "Could not open Settings.", Toast.LENGTH_SHORT).show() }
    }

    private fun videoServiceFor(botId: Long = activeBot.id): VideoService =
        VideoService(VideoSettingsStore(db), db, fileStore, mode = { store.mode })

    private suspend fun runVideoStart(prompt: String, seconds: Int, source: String, botId: Long = activeBot.id, botName: String = activeBot.name): VideoStartResult {
        val out = withContext(Dispatchers.IO) {
            try { videoServiceFor(botId).start(prompt, seconds, source, botId, botName) }
            catch (e: Exception) { VideoStartResult(false, "error", "Error: " + (e.message ?: "the video job could not start."), "Error: " + (e.message ?: "the video job could not start.")) }
        }
        if (out.ok) {
            try { SyncHooks.saved() } catch (e: Exception) { }
            try { VideoPollWorker.enqueue(applicationContext) } catch (e: Exception) { }
        }
        val json = out.cardJson
        if (json.isNotBlank()) {
            runOnUiThread {
                if (!isFinishing && !isDestroyed) {
                    store.items().add(UiItem.VideoCard(out.jobId, json))
                    notifyAndScroll()
                }
            }
        }
        return out
    }

    /** Refreshes real status/cards for video jobs from the durable queue. */
    private fun refreshVideoCards() {
        if (store.isIncognito() || store.mode != Mode.NORMAL) return
        try {
            val svc = videoServiceFor()
            val cards = svc.cards().reversed()
            if (cards.isEmpty()) return
            val items = store.items()
            var changed = false
            for (card in cards) {
                val id = card.optLong("jobId", 0L)
                if (id <= 0L) continue
                val idx = items.indexOfFirst { it is UiItem.VideoCard && it.jobId == id }
                val json = card.toString()
                if (idx >= 0) {
                    val old = items[idx] as UiItem.VideoCard
                    if (old.cardJson != json) { items[idx] = old.copy(cardJson = json); changed = true }
                } else if (card.optString("status") != "done" || card.optBoolean("saved", false)) {
                    items.add(UiItem.VideoCard(id, json)); changed = true
                }
            }
            if (changed) adapter.notifyDataSetChanged()
        } catch (e: Exception) { }
    }

    private val videoPoll = object : Runnable {
        override fun run() {
            refreshVideoCards()
            if (store.mode == Mode.NORMAL && !store.isIncognito()) mainHandler.postDelayed(this, 3000)
        }
    }

    private fun offerMadeFile(file: File, botId: Long = activeBot.id) {
        if (isFinishing || isDestroyed) return
        if (!store.isIncognito()) {
            try {
                db.recordFile(file.name, botId, System.currentTimeMillis())
                SyncHooks.saved()
            } catch (e: Exception) {
            }
        }
        val add = {
            if (!isFinishing && !isDestroyed) {
                store.items().add(UiItem.FileOffer(file.name))
                if (store.isIncognito()) {
                    store.items().add(
                        UiItem.Agent("Incognito file ${file.name}: share it now. It will be deleted when you leave Abliterated mode.")
                    )
                }
                notifyAndScroll()
            }
        }
        if (Looper.myLooper() == Looper.getMainLooper()) add() else runOnUiThread(add)
    }

    private suspend fun ensureNotificationPermission(): Boolean {
        if (Build.VERSION.SDK_INT < 33) return true
        if (ContextCompat.checkSelfPermission(this, Manifest.permission.POST_NOTIFICATIONS) == PackageManager.PERMISSION_GRANTED) {
            return true
        }
        return suspendCancellableCoroutine { cont ->
            notifPermContinuation = cont
            cont.invokeOnCancellation { notifPermContinuation = null }
            notifPermLauncher.launch(Manifest.permission.POST_NOTIFICATIONS)
        }
    }

    private fun hasMicPermission(): Boolean =
        ContextCompat.checkSelfPermission(this, Manifest.permission.RECORD_AUDIO) == PackageManager.PERMISSION_GRANTED

    private fun onMicDown() {
        stopSpeaking()
        if (busy) {
            setVoiceStatus("Wait for the current task to finish first.", true)
            return
        }
        if (!hasMicPermission()) {
            if (!VoicePrefs.micAsked(this)) {
                VoicePrefs.setMicAsked(this)
                setVoiceStatus("Rook needs the microphone to hear you. Allow it in the Android prompt.", false)
                micPermLauncher.launch(Manifest.permission.RECORD_AUDIO)
            } else {
                setVoiceStatus("Microphone permission is off. Rook still works with typing.", true)
            }
            return
        }
        startListening()
    }

    private fun onMicUp() {
        if (!listening) return
        if (debugVoiceSim()) {
            // Local test build only: the headless emulator has no microphone.
            // Release builds always use Android SpeechRecognizer and the phone microphone.
            mainHandler.removeCallbacksAndMessages(null)
            listening = false
            setListeningUi(false)
            val text = "What is two plus two?"
            setVoiceStatus("Heard: \"$text\"", false)
            input.setText(text)
            send()
            return
        }
        try {
            recognizer?.stopListening()
            if (listening) setVoiceStatus("Finishing...", false)
        } catch (e: Exception) {
            cancelListening()
            setVoiceStatus("Speech is not available right now. You can still type.", true)
        }
        mainHandler.postDelayed({
            if (listening) {
                cancelListening()
                setVoiceStatus("I did not catch that. Hold Mic and try again.", true)
            }
        }, 6000)
    }

    private fun debugVoiceSim(): Boolean = BuildConfig.DEBUG && BuildConfig.MOCK_BASE_URL.isNotBlank()

    private fun startListening() {
        if (listening) return
        if (debugVoiceSim()) {
            // Local test build only: stand-in for speech words when the emulator has no microphone.
            // Release builds skip this branch and use Android SpeechRecognizer below.
            listening = true
            setListeningUi(true)
            setVoiceStatus("Listening... release to send.", false)
            mainHandler.postDelayed({
                if (listening) setVoiceStatus("Listening: \"What is two plus two?\"", false)
            }, 700)
            return
        }
        if (!SpeechRecognizer.isRecognitionAvailable(this)) {
            setVoiceStatus("Speech recognition is not available on this phone. You can still type.", true)
            return
        }
        try {
            val rec = recognizer ?: SpeechRecognizer.createSpeechRecognizer(this).also {
                recognizer = it
                it.setRecognitionListener(recognitionListener)
            }
            val intent = Intent(RecognizerIntent.ACTION_RECOGNIZE_SPEECH).apply {
                putExtra(RecognizerIntent.EXTRA_LANGUAGE_MODEL, RecognizerIntent.LANGUAGE_MODEL_FREE_FORM)
                putExtra(RecognizerIntent.EXTRA_LANGUAGE, "en-US")
                putExtra(RecognizerIntent.EXTRA_PARTIAL_RESULTS, true)
                putExtra(RecognizerIntent.EXTRA_MAX_RESULTS, 1)
            }
            listening = true
            setListeningUi(true)
            setVoiceStatus("Listening... release to send.", false)
            rec.startListening(intent)
            safeLog("speech start")
        } catch (e: Exception) {
            listening = false
            setListeningUi(false)
            setVoiceStatus("Speech is not available right now. You can still type.", true)
        }
    }

    private fun cancelListening() {
        listening = false
        mainHandler.removeCallbacksAndMessages(null)
        try {
            recognizer?.cancel()
        } catch (e: Exception) {
        }
        setListeningUi(false)
    }

    private fun setListeningUi(on: Boolean) {
        val p = Palettes.forMode(store.mode)
        val d = resources.displayMetrics.density
        if (on) {
            Ui.filledIconButton(micButton, p, d, p.accentTop, p.accentBottom, p.accentText)
            micButton.contentDescription = "Listening. Release to send."
        } else {
            Ui.iconButton(micButton, p, d, p.textSecondary)
            micButton.contentDescription = "Hold to speak"
        }
    }

    private fun updateSpeakerButton() {
        val on = VoicePrefs.speakerEnabled(this)
        speakerButton.setImageResource(if (on) R.drawable.ic_volume else R.drawable.ic_volume_off)
        speakerButton.contentDescription = if (on) "Voice on" else "Voice off"
    }

    private fun setVoiceStatus(msg: String, error: Boolean) {
        voiceStatusError = error
        voiceStatus.text = msg
        voiceStatus.visibility = if (msg.isBlank()) View.GONE else View.VISIBLE
        val p = Palettes.forMode(store.mode)
        voiceStatus.setTextColor(if (error) p.errorText else p.textSecondary)
    }

    private fun stopSpeaking() {
        speaking = false
        try {
            ttsSpeaker?.stop()
        } catch (e: Exception) {
        }
        val s = voiceStatus.text?.toString().orEmpty()
        if (s.startsWith("Speaking")) setVoiceStatus("", false)
    }

    /** Reads only the final answer aloud. Helper lines, steps and tool noise never speak. */
    private fun speakFinalAnswer(text: String) {
        if (!VoicePrefs.speakerEnabled(this)) return
        val spoken = SpeechText.shortForSpeech(text)
        if (spoken.isBlank()) return
        val speaker = ttsSpeaker ?: TtsSpeaker(this).also { ttsSpeaker = it }
        speaker.speak(
            spoken,
            onStart = {
                runOnUiThread {
                    if (!isFinishing && !isDestroyed) {
                        speaking = true
                        setVoiceStatus("Speaking answer aloud...", false)
                    }
                }
            },
            onDone = {
                runOnUiThread {
                    if (speaking) {
                        speaking = false
                        if (voiceStatus.text?.toString().orEmpty().startsWith("Speaking")) setVoiceStatus("", false)
                    }
                }
            },
            onError = {
                runOnUiThread {
                    speaking = false
                    if (!isFinishing && !isDestroyed) {
                        setVoiceStatus("Text to speech is not available on this phone.", true)
                    }
                }
            }
        )
    }

    // ---- Piece 87: teach by recording, routine replay and the plain routine screen ----

    private fun styleTaughtButtons(p: Palette, d: Float) {
        if (!::recordButton.isInitialized) return
        val navy = 0xFF1F2A44.toInt()
        val cream = 0xFFFFF7E6.toInt()
        for (b in listOf(recordButton, routinesButton)) {
            b.background = Ui.gradient(d, cream, cream, navy, 1f, 12f)
            b.setTextColor(navy)
            b.stateListAnimator = null
        }
        recordButton.text = if (recording) "■ Stop" else "● Record"
        recordButton.contentDescription = if (recording) "Stop recording and save routine" else "Record a routine"
    }

    private fun toggleRecording() {
        if (store.mode != Mode.NORMAL || store.isIncognito()) {
            Toast.makeText(this, TaughtRoutineRules.ABL_OFF, Toast.LENGTH_SHORT).show()
            return
        }
        if (recording) stopRecording() else startRecording()
    }

    private fun startRecording() {
        taughtDraft.clear()
        pendingRecordCall = null
        recordingBotId = activeBot.id
        recordingChannelId = activeChannelId
        recording = true
        styleTaughtButtons(Palettes.forMode(store.mode), resources.displayMetrics.density)
        Toast.makeText(this, "Recording actions. Do the job once, then tap Stop.", Toast.LENGTH_SHORT).show()
    }

    private fun stopRecording() {
        recording = false
        pendingRecordCall = null
        styleTaughtButtons(Palettes.forMode(store.mode), resources.displayMetrics.density)
        if (taughtDraft.isEmpty()) {
            Toast.makeText(this, "Nothing was recorded. No action ran, so there is no routine to save.", Toast.LENGTH_LONG).show()
            return
        }
        val counts = taughtDraft.size
        val navy = 0xFF1F2A44.toInt()
        val box = LinearLayout(this).apply { orientation = LinearLayout.VERTICAL; setPadding(dp(20), dp(8), dp(20), 0) }
        box.addView(TextView(this).apply { text = "Routine name"; textSize = 12.5f; setTextColor(0xFF5B6478.toInt()) })
        val nameIn = EditText(this).apply { hint = "Open and read the file"; isSingleLine = true; textSize = 15f; setTextColor(navy) }
        box.addView(nameIn)
        box.addView(TextView(this).apply { text = "One line: what this routine does"; textSize = 12.5f; setTextColor(0xFF5B6478.toInt()); setPadding(0, dp(10), 0, 0) })
        val descIn = EditText(this).apply { hint = "Opens the saved note and reads it"; isSingleLine = true; textSize = 15f; setTextColor(navy) }
        box.addView(descIn)
        box.addView(TextView(this).apply {
            text = "$counts step(s) recorded. " + TaughtRoutineRules.LIMIT_LINE
            textSize = 12f; setTextColor(0xFF5B6478.toInt()); setPadding(0, dp(10), 0, 0)
        })
        val dialog = AlertDialog.Builder(this)
            .setTitle("Save routine")
            .setView(box)
            .setPositiveButton("Save routine") { _, _ ->
                val routine = TaughtRoutine(0L, nameIn.text.toString(), descIn.text.toString(), recordingBotId, recordingChannelId, taughtDraft.toList(), 0L, 0L)
                val err = TaughtRoutineRules.validate(routine.name, routine.description, routine.steps)
                if (err != null) {
                    Toast.makeText(this, err, Toast.LENGTH_LONG).show()
                    return@setPositiveButton
                }
                val id = db.addTaughtRoutine(routine)
                if (id > 0L) {
                    taughtDraft.clear()
                    SyncHooks.saved()
                    Toast.makeText(this, "Saved routine \"${routine.name.trim()}\" in this bot and channel.", Toast.LENGTH_LONG).show()
                } else Toast.makeText(this, "Could not save the routine.", Toast.LENGTH_LONG).show()
            }
            .setNegativeButton("Discard") { _, _ -> taughtDraft.clear() }
            .create()
        styleAlert(dialog)
        dialog.show()
    }

    private fun replayToolRunner(mem: MemoryService): ToolRunner = ToolRunner(
        memory = mem, files = fileStore, agentName = "main", depth = 0, chatLabel = "Routine replay",
        libraryAdd = { b, k, t, r, p, at -> db.addLibrary(b, k, t, r, p, at).also { SyncHooks.saved() } },
        incognito = { store.isIncognito() },
        onDraftCard = draftSinkFor(activeBot.id, mem.activeSessionId),
        draftSessionId = mem.activeSessionId,
        userRequest = "", chatKey = "bot-${activeBot.id}-s-${mem.activeSessionId}"
    )

    private fun startRoutineReplay(routine: TaughtRoutine, inputs: Map<String, String>, userText: String) {
        if (store.mode != Mode.NORMAL || store.isIncognito()) {
            Toast.makeText(this, TaughtRoutineRules.ABL_OFF, Toast.LENGTH_SHORT).show()
            return
        }
        if (busy) {
            Toast.makeText(this, "Wait for the current task to finish first.", Toast.LENGTH_SHORT).show()
            return
        }
        busy = true
        refreshSendState()
        val mem = memory
        val taskId = mem.startTask("Run routine: ${routine.name}")
        activeJob = lifecycleScope.launch {
            val indices = mutableListOf<Int>()
            try {
                val tools = replayToolRunner(mem)
                val res = RoutineReplay.run(routine, routine.steps, inputs, tools) { line ->
                    if (store.mode == Mode.NORMAL) {
                        store.items().add(UiItem.Step(line, StepState.RUNNING, result = "", raw = ""))
                        indices.add(store.items().size - 1)
                        adapter.notifyDataSetChanged()
                        scrollToBottom()
                    }
                }
                if (store.mode == Mode.NORMAL) {
                    for ((k, idx) in indices.withIndex()) {
                        if (idx in store.items().indices) {
                            val label = res.lines.getOrElse(k) { "" }
                            val state = if (!res.ok && k == indices.lastIndex) StepState.FAILED else StepState.DONE
                            store.items()[idx] = UiItem.Step(label, state, result = "", raw = "")
                        }
                    }
                    store.items().add(UiItem.Agent(res.message, !res.ok))
                    store.history().add(ChatMessage("assistant", (res.lines + res.message).joinToString("\n")))
                    adapter.notifyDataSetChanged()
                    notifyAndScroll()
                }
                mem.saveMessage("assistant", (res.lines + res.message).joinToString("\n"))
                mem.finishTask(taskId, if (res.ok) TaskStatus.DONE else TaskStatus.FAILED, res.message.take(120))
                SyncHooks.saved()
            } catch (e: CancellationException) {
                mem.finishTask(taskId, TaskStatus.FAILED, "Stopped.")
                throw e
            } catch (e: Exception) {
                val line = "Could not run the routine: " + (e.message ?: "unknown error")
                mem.finishTask(taskId, TaskStatus.FAILED, line.take(120))
                if (store.mode == Mode.NORMAL) {
                    store.items().add(UiItem.Agent(line, true))
                    store.history().add(ChatMessage("assistant", line))
                    notifyAndScroll()
                }
            } finally {
                busy = false
                activeJob = null
                runOnUiThread { refreshSendState(); refreshOpenTasks() }
            }
        }
    }

    private fun send() {
        if (!store.isIncognito() && !ModePrefs.isAbliterated(this) && activeBot.paused) {
            Toast.makeText(this, BotPauseRules.CHAT_LINE + " Tap Resume in this chat.", Toast.LENGTH_SHORT).show()
            return
        }
        val typed = input.text.toString().trim()
        val pending = PendingLocationSend(typed, pendingAttachments, pendingPrompt)
        val effective = listOf(typed, pendingPrompt).filter { it.isNotBlank() }.joinToString("\n\n")
        if (!busy && !resolvingLocation && effective.isNotBlank() && LocationRules.needsLocation(effective)) {
            val hasPerm = PhoneLocation(this).hasPermission()
            if (hasPerm) {
                resolveLocationAndSend(pending)
                return
            }
            if (!locationPrefs.getBoolean("asked", false)) {
                showLocationPermissionCard(pending)
                return
            }
            sendInternal(
                inputText = typed,
                attachments = pendingAttachments,
                defaultPrompt = pendingPrompt,
                locationNeeded = true,
                locationPlace = null,
                locationUnavailable = true
            )
            return
        }
        sendInternal(
            inputText = typed,
            attachments = pendingAttachments,
            defaultPrompt = pendingPrompt
        )
    }

    /** Finds the rough place, then sends the question with place context. Never keeps exact coordinates. */
    private fun resolveLocationAndSend(pending: PendingLocationSend) {
        if (resolvingLocation) return
        resolvingLocation = true
        lifecycleScope.launch {
            try {
                val place = withContext(Dispatchers.IO) { PhoneLocation(this@MainActivity).currentPlace() }
                resolvingLocation = false
                sendInternal(
                    inputText = pending.inputText,
                    attachments = pending.attachments,
                    defaultPrompt = pending.defaultPrompt,
                    locationNeeded = true,
                    locationPlace = place,
                    locationUnavailable = place == null
                )
            } catch (e: Exception) {
                resolvingLocation = false
                sendInternal(
                    inputText = pending.inputText,
                    attachments = pending.attachments,
                    defaultPrompt = pending.defaultPrompt,
                    locationNeeded = true,
                    locationPlace = null,
                    locationUnavailable = true
                )
            }
        }
    }

    /** One plain permission card, shown only the first time a question needs location. Never on launch. */
    private fun showLocationPermissionCard(pending: PendingLocationSend) {
        pendingLocationSend = pending
        val d = AlertDialog.Builder(this)
            .setTitle("Use your location?")
            .setMessage("Rook can use your area for questions like \"near me\", \"closest\" and \"how far\". It uses a rough place, not your exact address. Your location is never put on a shared page or saved to memory.")
            .setPositiveButton("Allow") { _, _ -> locationPermLauncher.launch(Manifest.permission.ACCESS_COARSE_LOCATION) }
            .setNegativeButton("Not now") { _, _ ->
                locationPrefs.edit().putBoolean("asked", true).apply()
                pendingLocationSend = null
                sendInternal(pending.inputText, pending.attachments, pending.defaultPrompt,
                    locationNeeded = true, locationPlace = null, locationUnavailable = true)
            }
            .setCancelable(false)
            .create()
        styleAlert(d)
        d.show()
    }

    /** Makes a plain AlertDialog readable in the current dark palette. */
    private fun styleAlert(d: AlertDialog) {
        d.setOnShowListener {
            val p = Palettes.forMode(store.mode)
            fun walk(v: View) {
                if (v is Button) v.setTextColor(p.accentTop)
                else if (v is TextView) v.setTextColor(p.textPrimary)
                if (v is ViewGroup) for (i in 0 until v.childCount) walk(v.getChildAt(i))
            }
            d.window?.decorView?.let { walk(it) }
            d.window?.setBackgroundDrawable(Ui.cardBackground(resources.displayMetrics.density, p.cardTop, p.cardBottom, p.cardStroke, 20f, 18f))
        }
    }

    private fun sendInternal(
        inputText: String,
        attachments: List<Attachment>,
        defaultPrompt: String,
        extraPrompt: String = "",
        shownOverride: String? = null,
        lrwRun: Boolean = false,
        lrwTrigger: String = "manual",
        autoLine: String? = null,
        locationNeeded: Boolean = false,
        locationPlace: Place? = null,
        locationUnavailable: Boolean = false,
        replayRoutineId: Long = 0L,
        replayInputs: Map<String, String> = emptyMap()
    ) {
        if (busy) return
        val modelText = listOf(inputText, extraPrompt).filter { it.isNotBlank() }.joinToString("\n\n")
            .ifBlank { defaultPrompt }
            .ifBlank { if (attachments.isNotEmpty()) "Tell me about the attached file." else "" }
        val shownText = shownOverride ?: inputText.ifBlank { defaultPrompt }
            .ifBlank { if (attachments.isNotEmpty()) "Tell me about the attached file." else "" }
        if (modelText.isEmpty() && attachments.isEmpty()) return
        if (modelText.isEmpty()) return
        stopSpeaking()
        val vs = voiceStatus.text?.toString().orEmpty()
        if (vs.startsWith("Heard") || vs.startsWith("Listening") || vs.startsWith("Finishing")) {
            setVoiceStatus("", false)
        }
        phoneSetupAdded = false
        stoppedByUser = false
        input.setText("")
        pendingAttachments = emptyList()
        pendingPrompt = ""
        updateAttachStatus()

        val activeMode = store.mode
        val isNormal = activeMode == Mode.NORMAL
        val displayAtts = attachments.filter { !it.hidden }
        val modelAtts = attachments.filter { !it.noModel && (it.base64 != null || it.text != null) }
        if (displayAtts.isNotEmpty()) lastAttachmentSend = Triple(inputText, attachments, defaultPrompt)
        val chatTitle = if (activeBot.id == BotRules.ROOK_ID) "Chat" else activeBot.name
        val turnText = shownText.replace(Regex("\\s+"), " ").trim().take(120).ifBlank { "Read the attached file" }
        if (isNormal && displayAtts.isNotEmpty()) {
            val now = System.currentTimeMillis()
            for (a in displayAtts) {
                try {
                    val libKind = LibraryRules.libraryKindOf(a.name)
                    db.recordAttachmentLibrary(
                        activeBot.id, libKind, a.name, a.savedName,
                        if (a.kind == AttachmentKind.IMAGE) "" else MediaRules.kindLabel(a.name),
                        now, a.bytes, a.mime, chatTitle, turnText
                    )
                    SyncHooks.saved()
                } catch (e: Exception) { }
            }
        }
        ChatDayRules.todayHeaderIfNeeded(store.items())?.let { store.items().add(it) }
        store.items().add(UiItem.User(shownText, null, displayAtts))
        if (isNormal && attachments.isEmpty() && db.findActiveRun(activeBot.id, modelText) != null) {
            store.items().add(UiItem.Agent("that run is already running in the background.", true))
            notifyAndScroll()
            return
        }
        if (autoLine != null) store.items().add(UiItem.Agent(autoLine))
        notifyAndScroll()
        val userMessage = ChatMessage("user", modelText, modelAtts)
        store.history().add(userMessage)

        // Piece 65: Piece 46 permission gate covers attachments before any model sees them.
        for (a in displayAtts) {
            val needsVision = a.kind == AttachmentKind.IMAGE || (a.scanned && a.base64 != null)
            val blockLine = AttachmentRules.blockedForAttachment(activeBot, a.kind, needsVision)
            if (blockLine != null) {
                store.history().add(ChatMessage("assistant", blockLine))
                store.items().add(UiItem.Agent(blockLine, true))
                if (isNormal) memory.saveMessage("assistant", blockLine)
                notifyAndScroll()
                return
            }
        }

        // Piece 64: plain-words alarms, reminders, timers and bot wake-ups are handled here, before any model call.
        if (attachments.isEmpty()) {
            val alarmRes = try { alarmEngine.handleChat(modelText) } catch (e: Exception) { null }
            if (alarmRes != null) {
                val line = if (alarmRes.ok) alarmRes.message else alarmRes.error.ifBlank { alarmRes.message }
                store.history().add(ChatMessage("assistant", line))
                store.items().add(UiItem.Agent(line))
                if (isNormal) memory.saveMessage("assistant", line)
                notifyAndScroll()
                updateAlarmBanner()
                return
            }
        }

        // Android exposes no public alarm or timer list. Never send this to phone screen control or invent one.
        if (attachments.isEmpty() && ClockAlarmRules.isListRequest(modelText)) {
            val answer = ClockAlarmRules.LIST_LINE
            store.history().add(ChatMessage("assistant", answer))
            store.items().add(UiItem.Agent(answer))
            if (isNormal) memory.saveMessage("assistant", answer)
            notifyAndScroll()
            return
        }

        // Piece 87: a plain request for a saved routine runs its fixed steps, never the model.
        if (isNormal && attachments.isEmpty() && !lrwRun && activeMode == Mode.NORMAL) {
            val matches = if (replayRoutineId > 0L) {
                listOfNotNull(db.taughtRoutine(replayRoutineId)?.takeIf { it.botId == activeBot.id && it.channelId == activeChannelId })
            } else TaughtRoutineRules.matchesRequest(modelText, db.allTaughtRoutines(), activeBot.id, activeChannelId)
            if (matches.size == 1) {
                memory.saveMessage("user", shownText)
                startRoutineReplay(matches[0], replayInputs, shownText)
                return
            }
            if (matches.size > 1) {
                val line = "Which routine? Name one: " + matches.joinToString(", ") { it.name } + "."
                store.history().add(ChatMessage("assistant", line))
                store.items().add(UiItem.Agent(line))
                memory.saveMessage("assistant", line)
                notifyAndScroll()
                return
            }
        }

        // Image work always goes to the free image path, in Normal and Abliterated, so it never ends as text or a document.
        val imageKind = ImageRequests.classify(modelText, attachments.any { it.base64 != null }, imageFilesInFolder())
        if (imageKind != ImageRequests.Kind.NONE) {
            startImageTurn(activeMode, shownText, modelText, attachments, imageKind)
            return
        }

        val hasImages = modelAtts.any { it.base64 != null }
        val isPdf = attachments.any { AttachmentRules.kind(it.mime, it.name) == AttachmentKind.PDF || it.kind == AttachmentKind.PDF }
        val directNoModelLines = attachments.filter { it.noModel }.map { it.directLine }.filter { it.isNotBlank() }.distinct()
        if (modelAtts.isEmpty() && displayAtts.isNotEmpty()) {
            val reply = directNoModelLines.joinToString("\n").ifBlank { AttachmentRules.otherLine() }
            store.history().add(ChatMessage("assistant", reply))
            store.items().add(UiItem.Agent(reply))
            if (isNormal) memory.saveMessage("assistant", reply)
            notifyAndScroll()
            return
        }
        val baseEndpoints: List<Endpoint> =
            if (activeMode == Mode.ABLITERATED) listOfNotNull(abliteratedEndpoint()) else BuiltInKeys.normalEndpoints()
        var directVisionOffer: Endpoint? = null
        var endpoints: List<Endpoint> = emptyList()
        if (hasImages) {
            val allEndpoints = if (activeMode == Mode.ABLITERATED) (listOfNotNull(abliteratedEndpoint()) + BuiltInKeys.normalEndpoints()) else BuiltInKeys.normalEndpoints()
            val chosen = allEndpoints.firstOrNull { it.provider.equals(activeBot.model, true) }
            val visionAll = Endpoints.forAttachments(if (activeMode == Mode.ABLITERATED) (listOfNotNull(abliteratedEndpoint()) + BuiltInKeys.normalEndpoints()) else BuiltInKeys.normalEndpoints(), true)
            when {
                chosen != null && !chosen.supportsImages -> { directVisionOffer = visionAll.firstOrNull() }
                chosen != null && chosen.supportsImages -> endpoints = listOf(chosen) + visionAll.filter { !it.provider.equals(chosen.provider, true) }
                visionAll.isNotEmpty() -> endpoints = visionAll
                else -> { directVisionOffer = null }
            }
            if (endpoints.isEmpty()) {
                val offer = directVisionOffer
                val msg = AttachmentRules.VISION_LINE + (if (offer != null) " " + AttachmentRules.visionOfferLine(offer.displayName) else "") + " i saved the file in this bot's Library."
                store.history().add(ChatMessage("assistant", msg))
                store.items().add(UiItem.Agent(msg, visionOfferKey = offer?.provider?.lowercase() ?: "", visionOfferLabel = offer?.displayName ?: "", visionOfferPrompt = modelText))
                if (isNormal) memory.saveMessage("assistant", msg)
                notifyAndScroll()
                return
            }
        } else {
            if (baseEndpoints.isEmpty()) {
                val msg = if (activeMode == Mode.ABLITERATED) {
                    "Abliterated mode needs its built-in model key or a custom endpoint in Settings."
                } else {
                    "This build has no built-in model key, so I cannot call the model."
                }
                store.items().add(UiItem.Agent(msg, true))
                notifyAndScroll()
                return
            }
            val sharedEndpoints = Endpoints.forAttachments(baseEndpoints, false)
            endpoints = if (activeMode == Mode.ABLITERATED) sharedEndpoints else BotModelRules.resolve(sharedEndpoints, activeBot.model, false)
        }
        var allowlistLine = ""
        var allowlistStopped = ""
        if (activeMode != Mode.ABLITERATED && endpoints.isNotEmpty()) {
            val policy = BotModelAllowlist.resolveOrdered(endpoints, activeBot)
            endpoints = policy.endpoints
            if (policy.usedFallback) allowlistLine = policy.line
            allowlistStopped = policy.stopped
        }
        if (allowlistStopped.isNotBlank()) {
            store.items().add(UiItem.Agent(allowlistStopped, true))
            notifyAndScroll()
            return
        }
        val activeOverride = endpoints.firstOrNull()?.botOverride == true || (hasImages && directVisionOffer == null && activeBot.model.isNotBlank() && endpoints.firstOrNull()?.provider.equals(activeBot.model, true))
        if (endpoints.isEmpty()) {
            val msg = if (hasImages) AttachmentRules.VISION_LINE + " i saved the file in this bot's Library." else if (activeMode == Mode.ABLITERATED) {
                "Abliterated mode needs its built-in model key or a custom endpoint in Settings."
            } else {
                "This build has no built-in model key, so I cannot call the model."
            }
            store.items().add(UiItem.Agent(msg, true))
            notifyAndScroll()
            return
        }

        // Piece 62: plain text Normal turns run as a durable foreground WorkManager run.
        if (isNormal && !lrwRun && attachments.isEmpty() && !hasImages && !isPdf && !locationNeeded && activeMode == Mode.NORMAL && !recording) {
            memory.saveMessage("user", shownText)
            startBackgroundRun(modelText, shownText)
            return
        }
        if (allowlistLine.isNotBlank()) {
            store.items().add(UiItem.Step(allowlistLine, StepState.DONE, result = "", raw = ""))
            notifyAndScroll()
        }

        // Save the task as open BEFORE any model call so it survives a restart.
        val taskId = if (isNormal) memory.startTask(shownText) else null
        if (isNormal) memory.saveMessage("user", shownText)
        usedSkills.clear()
        cloudStepIndex = -1
        val visionNote = if (hasImages) "\n\nA picture is attached to this message. Look only at that picture and answer from what is really visible: name what is there, read text, and describe what it looks like. If it is blurry or unclear, say so plainly. If the model refuses, say it refused. Never invent details that are not in the picture." else ""
        val locationBlock = if (locationNeeded) {
            if (locationPlace != null) LocationRules.contextLine(locationPlace) else LocationRules.unknownContextLine()
        } else ""
        val locationQuery: (String) -> String = if (locationNeeded && locationPlace != null) {
            { q -> LocationRules.applyToQuery(q, locationPlace) }
        } else { { q -> q } }
        val system = (if (isNormal && lrwRun) LrwPrompt.system(lrwStore.load()) else if (isNormal) BotPrompt.single(activeBot, memory.promptBlock(modelText), db.skills(activeBot.id)) else AgentPrompt.abliterated()) +
            visionNote + (if (locationBlock.isNotBlank()) "\n\n" + locationBlock else "")

        store.items().add(UiItem.Typing)
        busy = true
        refreshSendState()
        refreshOpenTasks()
        val historySnapshot = store.history().toList()
        val jobBotId = activeBot.id

        activeJob = lifecycleScope.launch {
            var team: AgentTeam? = null
            var delegationSession: DelegationSession? = null
            try {
                val helperLines = HashMap<String, Int>()
                val helperLabels = HashMap<String, String>()
                var sessionRef: DelegationSession? = null
                if (isNormal) {
                    val session = DelegationSession(
                        scope = lifecycleScope,
                        botsProvider = { db.bots().filter { !it.archived }.ifEmpty { listOf(activeBot) } },
                        runPiece = { piece, depth, lineage ->
                            val target = db.bot(piece.targetBotId) ?: throw IllegalStateException("Bot ${piece.targetName} is no longer active.")
                            if (target.archived) throw IllegalStateException("Bot ${target.name} is archived.")
                            if (store.mode != Mode.NORMAL || store.isIncognito()) throw IllegalStateException("Abliterated mode never runs handed-out pieces.")
                            val targetMemory = MemoryService(db, incognito = { store.isIncognito() }, botId = target.id, channelId = activeChannelId)
                            val givenText = StringBuilder(piece.text)
                            for (name in piece.files) {
                                if (!DelegationRules.isTextFile(name)) continue
                                try {
                                    val f = fileStore.find(name)
                                    if (f != null && f.isFile && f.length() in 1L..65536L) {
                                        givenText.append("\n\nContents of ").append(name).append(":\n").append(f.readText())
                                    }
                                } catch (e: Exception) { }
                            }
                            val taskMessage = DelegationRules.contextMessage(piece.callerName, piece.task, givenText.toString(), piece.files)
                            val prior = targetMemory.recentMessages(20).filter { it.role == "user" || it.role == "assistant" }
                            targetMemory.saveMessage("user", taskMessage)
                            val targetOps = ScopedDelegationOps(
                                sessionRef ?: throw IllegalStateException("Delegation is not ready."),
                                target.id, target.name, depth, lineage, piece.pieceId
                            )
                            val targetTools = ToolRunner(
                                memory = targetMemory,
                                files = fileStore,
                                team = null,
                                delegation = targetOps,
                                agentName = target.name,
                                depth = depth,
                                chatLabel = "Handed-out task",
                                onFileMade = { file -> offerMadeFile(file, target.id) },
                                videoStart = { p, sec, src -> runVideoStart(p, sec, src, target.id, target.name) },
                                libraryAdd = { b, k, t, r, p, at -> db.addLibrary(b, k, t, r, p, at).also { SyncHooks.saved() } },
                                onSkillUsed = { name -> usedSkills.add(name) },
                                onBlocked = { line -> permissionBlocked(line) },
                                onDraftCard = draftSinkFor(target.id),
                                draftSessionId = try { db.ensureLatestSessionForBot(target.id, System.currentTimeMillis()) } catch (e: Exception) { 0L }
                            )
                            val targetSystem = BotPrompt.delegated(
                                target,
                                targetMemory.promptBlock(piece.task),
                                db.skills(target.id),
                                piece.callerName,
                                depth,
                                db.bots().filter { !it.archived && it.id != target.id }
                            )
                            val targetPolicy = BotModelAllowlist.resolve(Endpoints.forAttachments(baseEndpoints, false), target, false)
                            if (targetPolicy.stopped.isNotBlank()) throw IllegalStateException(targetPolicy.stopped)
                            val targetEndpoints = targetPolicy.endpoints
                            val targetOverride = targetEndpoints.firstOrNull()?.botOverride == true
                            val targetAgent = Agent(client)
                            val rawOut = targetAgent.run(
                                endpoints = targetEndpoints,
                                maxSteps = 8,
                                history = prior + ChatMessage("user", taskMessage),
                                tools = targetTools,
                                system = targetSystem,
                                purpose = if (targetOverride) BotModelRules.purpose("Bot chat", target.name, target.model) else "Bot chat",
                                onStepStart = { label -> safeLog("DELEGATE ${target.name} CALL: ${label.take(140)}") },
                                onStepEnd = { label, ok, snippet ->
                                    safeLog("DELEGATE ${target.name} END ok=$ok: ${label.take(140)}")
                                    if (snippet.isNotBlank()) {
                                        safeLog("DELEGATE ${target.name} RESULT: " + snippet.take(220).replace("\n", " | "))
                                    }
                                }
                            )
                            LastModelUsed.set(this@MainActivity, target.id, targetAgent.lastUsed)
                            val out = BotModelAllowlist.unattendedResult(targetPolicy, rawOut)
                            if (store.mode != Mode.NORMAL || store.isIncognito()) throw IllegalStateException("Abliterated mode never stores handed-out pieces.")
                            targetMemory.saveMessage("assistant", out)
                            SyncHooks.saved()
                            out
                        },
                        publish = { rec ->
                            if (store.mode == Mode.NORMAL && !store.isIncognito()) {
                                lifecycleScope.launch {
                                    try { SyncManager.submitDelegationRecord(rec) } catch (e: Exception) { }
                                }
                            }
                        },
                        onChange = { rec -> handleDelegationRecord(activeMode, jobBotId, rec) },
                        isNormal = { isNormal && store.mode == Mode.NORMAL },
                        isIncognito = { store.isIncognito() }
                    )
                    sessionRef = session
                    delegationSession = session
                }
                val helperCounter = java.util.concurrent.atomic.AtomicInteger(0)
                val newTeam = AgentTeam(
                    scope = lifecycleScope,
                    memory = memory,
                    isNormal = isNormal,
                    runHelper = { helperName, brief, depth ->
                        val helperIdx = helperCounter.getAndIncrement()
                        // A bot's own model is used by every helper too; only a shared chain rotates.
                        val orderedEndpoints = if (endpoints.firstOrNull()?.botOverride != true && endpoints.size > 1) {
                            val first = helperIdx % endpoints.size
                            listOf(endpoints[first]) + endpoints.filterIndexed { i, _ -> i != first }
                        } else endpoints
                        val helperTools = ToolRunner(
                            memory = memory,
                            files = fileStore,
                            team = team,
                            // Helpers read pages with a direct fetch, not the shared chat WebView.
                            // That keeps three helpers fast and parallel, and skips blocked pages at once.
                            web = BackgroundWeb(),
                            agentName = helperName,
                            depth = depth,
                            chatLabel = "Helper bot",
                            onFileMade = { file -> offerMadeFile(file) },
                            videoStart = { p, sec, src -> runVideoStart(p, sec, src) },
                            libraryAdd = { b, k, t, r, p, at -> db.addLibrary(b, k, t, r, p, at).also { SyncHooks.saved() } },
                            onSkillUsed = { name -> usedSkills.add(name) },
                            locationQuery = locationQuery,
                            onBlocked = { line -> permissionBlocked(line) },
                            onDraftCard = draftSinkFor(activeBot.id, memory.activeSessionId),
                            draftSessionId = memory.activeSessionId
                        )
                        val helperSystem = AgentPrompt.helperPrompt(
                            helperName, brief, depth,
                            if (isNormal) memory.promptBlock(brief) else "",
                            if (isNormal) BotPrompt.single(activeBot, "", db.skills(activeBot.id)) else AgentPrompt.abliterated()
                        ) + (if (locationBlock.isNotBlank()) "\n\n" + locationBlock else "")
                        var out = Agent(client).run(
                            endpoints = orderedEndpoints,
                            maxSteps = 10,
                            history = listOf(ChatMessage("user", brief)),
                            tools = helperTools,
                            system = helperSystem,
                            onStepStart = { label -> safeLog("HELPER $helperName CALL: ${label.take(140)}") },
                            onStepEnd = { label, ok, snippet ->
                                safeLog("HELPER $helperName END ok=$ok: ${label.take(140)}")
                                if (snippet.isNotBlank()) {
                                    safeLog("HELPER $helperName RESULT: " + snippet.take(1800).replace("\n", " | "))
                                    if (ok) team?.notePartial(helperName, snippet.take(500))
                                }
                            },
                            requireWeb = true,
                            hardStopMs = 50_000L,
                            purpose = if (orderedEndpoints.firstOrNull()?.botOverride == true) BotModelRules.purpose("Helper", activeBot.name, activeBot.model) else "Helper",
                            tracking = if (activeMode == Mode.ABLITERATED) ModelTracking.ABLITERATED else ModelTracking.NORMAL
                        )
                        // Guaranteed working route: if the helper model did not return a real page URL,
                        // run its search query and fetch the first readable result directly.
                        if (isNormal && !TeamRules.hasRealSource(out)) {
                            val baseQuery = TeamResearchRules.queryOf(brief)
                            val tried = linkedSetOf<String>()
                            var found = ""
                            for (qq in TeamResearchRules.fallbackQueries(baseQuery)) {
                                if (found.isNotBlank()) break
                                val sr = try { helperTools.run(ToolCall("web_search", org.json.JSONObject().put("query", qq).put("max_results", 5))) } catch (e: Exception) { null } ?: continue
                                if (!sr.ok) continue
                                val urls = Regex("Link:\\s*(https?://[^\\s]+)").findAll(sr.text).map { it.groupValues[1].trimEnd('.', ',', ')') }
                                    .distinct().filter { !TeamRules.isSearchUrl(it) }.take(6).toList()
                                for (u in urls) {
                                    if (found.isNotBlank()) break
                                    if (!tried.add(u)) continue
                                    val info = try { withContext(Dispatchers.IO) { BackgroundWeb.fetchPage(u) } } catch (e: Exception) { continue }
                                    if (info.error != null || info.text.length < 120) continue
                                    val line = TeamResearchRules.pickFinding(info.text, baseQuery)
                                    if (line.isNotBlank()) found = line + "\nLink: " + u
                                }
                            }
                            if (found.isNotBlank()) {
                                safeLog("HELPER $helperName FALLBACK SOURCE: " + found.take(300).replace("\n", " | "))
                                out = found
                            }
                        }
                        out
                    },
                    onStart = { helperName, brief ->
                        safeLog("HELPER $helperName STARTED: ${brief.take(120)}")
                        if (store.mode == activeMode) {
                            runOnUiThread {
                                if (store.mode == activeMode) {
                                    val helperLine = StepRules.helperAskNote(helperName, brief)
                                    helperLabels[helperName] = helperLine
                                    helperLines[helperName] = store.items().size
                                    store.items().add(UiItem.Step(helperLine, StepState.RUNNING, note = helperLine))
                                    notifyAndScroll()
                                }
                            }
                        }
                    },
                    onDone = { helperName, ok, line ->
                        safeLog("HELPER $helperName ${if (ok) "DONE" else "FAILED"}: $line")
                        if (store.mode == activeMode) {
                            runOnUiThread {
                                val idx = helperLines[helperName]
                                if (idx != null && idx >= 0 && idx < store.items().size) {
                                    val helperLine = helperLabels[helperName] ?: StepRules.helperAskNote(helperName, "")
                                    val resultLine = if (ok) "" else StepRules.resultLine("spawn_agent", false, line)
                                    val say = StepRules.helperSayNote(helperName, ok, line)
                                    store.items()[idx] = UiItem.Step(
                                        helperLine,
                                        if (ok) StepState.DONE else StepState.FAILED,
                                        result = resultLine,
                                        note = say
                                    )
                                    adapter.notifyItemChanged(idx)
                                }
                            }
                        }
                    }
                )
                team = newTeam
                activeTeam = newTeam
                val rootOps = delegationSession?.let { s ->
                    ScopedDelegationOps(s, activeBot.id, activeBot.name, 0, listOf(activeBot.id), "")
                }
                val mainTools = ToolRunner(
                    memory = memory,
                    files = fileStore,
                    team = newTeam,
                    delegation = rootOps,
                    agentName = "main",
                    depth = 0,
                    onFileMade = { file -> offerMadeFile(file) },
                    videoStart = { p, sec, src -> runVideoStart(p, sec, src) },
                    libraryAdd = { b, k, t, r, p, at -> db.addLibrary(b, k, t, r, p, at).also { SyncHooks.saved() } },
                    onSkillUsed = { name -> usedSkills.add(name) },
                    lrwStore = lrwStore,
                    incognito = { store.isIncognito() },
                    locationQuery = locationQuery,
                    onBlocked = { line -> permissionBlocked(line) },
                    userRequest = shownText,
                    chatKey = "bot-${activeBot.id}-s-${memory.activeSessionId}",
                    onDraftCard = draftSinkFor(activeBot.id, memory.activeSessionId),
                    draftSessionId = memory.activeSessionId
                )
                val lrwStartedAt = System.currentTimeMillis()
                // A research or price question always runs as a real three-helper team.
                var teamPreInbox = ""
                if (isNormal && newTeam.helperCount() == 0 && TeamResearchRules.isResearchJob(shownText)) {
                    for ((hn, hb) in TeamResearchRules.briefs(shownText)) {
                        newTeam.spawn("main", 0, hn, hb)
                    }
                    teamPreInbox = newTeam.readInbox("main", 15_000L)
                }
                val mainSystem = if (teamPreInbox.isNotBlank()) {
                    system + "\n\nThe three team helpers already ran for this question and finished. Do not call spawn_agent or web_search yourself unless a helper gave no source. Here are their inbox results:\n" +
                        teamPreInbox.take(9000) +
                        "\n\nWrite the final answer from these helper findings. Name each helper's real link. If fewer than three helpers have a real source, say that plainly."
                } else system
                val agent = Agent(client)
                var stepThinking = ""
                var stepRaw = ""
                var stepResult = ""
                var stepNote = ""
                var finalText = agent.run(
                    endpoints = endpoints,
                    maxSteps = if (isNormal) 30 else 12,
                    history = historySnapshot,
                    tools = mainTools,
                    system = mainSystem,
                    purpose = if (activeOverride) BotModelRules.purpose("Chat", activeBot.name, activeBot.model) else "Chat",
                    tracking = if (activeMode == Mode.ABLITERATED) ModelTracking.ABLITERATED else ModelTracking.NORMAL,
                    onModelSwitch = { line ->
                        safeLog("SWITCH: $line")
                        if (store.mode == activeMode) {
                            store.items().add(UiItem.Step(line, StepState.DONE, result = "", raw = ""))
                            notifyAndScroll()
                        }
                    },
                    onToolStart = { call ->
                        if (recording && call.name != "final_answer" && call.name != "plan_run") pendingRecordCall = call
                    },
                    onStepDetail = { _, thinking, raw ->
                        stepThinking = StepRules.thinkingLine(thinking)
                        stepRaw = raw
                        stepResult = ""
                    },
                    onStepNote = { note -> stepNote = note },
                    onStepResult = { _, result, ok ->
                        stepResult = result
                        if (store.mode == activeMode && currentStepIndex >= 0 && currentStepIndex < store.items().size) {
                            val cur = store.items()[currentStepIndex]
                            if (cur is UiItem.Step) {
                                store.items()[currentStepIndex] = cur.copy(result = result, raw = stepRaw, thinking = stepThinking, note = stepNote)
                                adapter.notifyItemChanged(currentStepIndex)
                            }
                        }
                    },
                    onStepStart = { label ->
                        safeLog("CALL: $label")
                        if (isNormal) memory.touchTask(taskId, TaskStatus.WORKING, label)
                        if (store.mode == activeMode) {
                            store.items().add(UiItem.Step(label, StepState.RUNNING, thinking = StepRules.thinkingLine(stepThinking), raw = stepRaw, note = stepNote))
                            currentStepIndex = adapter.lastIndex()
                            notifyAndScroll()
                        }
                    },
                    onStepEnd = { label, ok, snippet ->
                        safeLog("END ok=$ok: $label")
                        if (recording) {
                            val call = pendingRecordCall
                            pendingRecordCall = null
                            if (call != null && taughtDraft.size < TaughtRoutineRules.MAX_STEPS) {
                                taughtDraft.add(TaughtRoutineRules.newStep(call, snippet, taughtDraft.size + 1))
                            }
                        }
                        if (snippet.isNotBlank()) {
                            safeLog("RESULT: " + snippet.take(360).replace("\n", " | "))
                        }
                        if (isNormal) memory.touchTask(taskId, TaskStatus.WORKING, label)
                        if (store.mode == activeMode && currentStepIndex >= 0 && currentStepIndex < store.items().size) {
                            store.items()[currentStepIndex] = UiItem.Step(
                                label,
                                if (ok) StepState.DONE else StepState.FAILED,
                                thinking = StepRules.thinkingLine(stepThinking),
                                result = if (stepResult.isBlank() && !ok) StepRules.resultLine("", false, snippet) else stepResult,
                                raw = stepRaw,
                                rawResult = snippet,
                                note = stepNote
                            )
                            adapter.notifyItemChanged(currentStepIndex)
                        }
                        if (snippet.contains("Screen control is off") && !phoneSetupAdded && store.mode == activeMode) {
                            phoneSetupAdded = true
                            store.items().add(
                                UiItem.PhoneSetup(
                                    "Screen control is off. Turn on Rook Screen Control in Settings > Accessibility."
                                )
                            )
                            notifyAndScroll()
                        }
                    }
                )
                LastModelUsed.set(this@MainActivity, activeBot.id, agent.lastUsed)
                updateModelText()
                finalText = Agent.visibleAnswer(finalText)
                val extraLines = ArrayList<String>()
                for (a in displayAtts) {
                    if (a.kind == AttachmentKind.PDF && a.pageCount > 0) {
                        val readList = if (a.readPages > 0) (1..a.pageCount).filter { it !in a.unreadablePages } else emptyList()
                        extraLines.add(AttachmentRules.pdfSummary(a.pageCount, readList, a.unreadablePages, a.scanned, a.scanned && a.base64 != null))
                    }
                }
                for (line in directNoModelLines) if (!extraLines.contains(line)) extraLines.add(line)
                val cleanExtras = extraLines.map { it.trim() }.filter { it.isNotEmpty() }
                if (cleanExtras.isNotEmpty() && cleanExtras.none { finalText.contains(it) }) {
                    finalText = finalText.trimEnd() + "\n\n" + cleanExtras.joinToString("\n")
                }
                // The team result block always shows each helper finding with its real links and
                // one plain line that says how many helpers came back with a real source.
                if (team != null && team!!.helperCount() > 0) {
                    val block = team!!.reportBlock()
                    if (block.isNotBlank() && !finalText.contains("helpers came back with a real source")) {
                        finalText = finalText.trimEnd() + "\n\n" + block
                    }
                }
                var lrwFinal = finalText
                if (lrwRun && isNormal && !lrwFinal.contains("Nothing was sent", ignoreCase = true)) {
                    lrwFinal = lrwFinal.trimEnd() + "\n\nNothing was sent."
                }
                if (locationNeeded) lrwFinal = LocationRules.ensureLocationLine(lrwFinal, locationPlace, true)
                val shownAnswer = lrwFinal + SkillRules.feedbackLine(usedSkills)
                if (store.mode == activeMode) {
                    store.history().add(ChatMessage("assistant", shownAnswer))
                    store.items().add(UiItem.Agent(shownAnswer, offerSkill = isNormal && agent.lastOfferSkill, tryAgain = agent.lastTryAgain))
                    notifyBotEvent(BotNotifyRules.RESULT, "${activeBot.name} answered", shownAnswer)
                    speakFinalAnswer(finalText)
                }
                if (isNormal) {
                    memory.saveMessage("assistant", shownAnswer)
                    memory.finishTask(taskId, TaskStatus.DONE, "Answered.")
                    if (lrwRun) {
                        try {
                            val ws = lrwStore.load()
                            val lrwEndedAt = System.currentTimeMillis()
                            val lrwFailed = lrwFinal.contains("stopped early", ignoreCase = true) ||
                                lrwFinal.startsWith("Run failed", ignoreCase = true) ||
                                lrwFinal.contains("could not run", ignoreCase = true)
                            lrwStore.markRun(lrwTrigger, lrwFinal, ws, lrwEndedAt, lrwEndedAt - lrwStartedAt, if (lrwFailed) "failed" else "done")
                        } catch (e: Exception) { }
                    }
                    withContext(Dispatchers.Main) { maybeSuggest() }
                }
            } catch (e: CancellationException) {
                if (isNormal) memory.finishTask(taskId, TaskStatus.FAILED, if (stoppedByUser) "Stopped by STOP." else "Cancelled.")
                if (stoppedByUser && store.mode == activeMode) {
                    store.items().add(UiItem.Agent("Stopped by STOP.", true))
                    notifyAndScroll()
                }
                throw e
            } catch (e: Exception) {
                val err = if (hasImages) {
                    val what = if (isPdf) "PDF" else "image"
                    "I could not read that $what. ${FallbackRules.plainReason(e.message).replaceFirstChar { it.uppercase() }}. Try again in a minute."
                } else {
                    FallbackRules.finalLine(null, e.message)
                }
                if (isNormal) memory.finishTask(taskId, TaskStatus.FAILED, err)
                if (store.mode == activeMode) {
                    val h = store.history()
                    if (h.isNotEmpty() && h.last().role == "user") h.removeAt(h.lastIndex)
                    store.items().add(UiItem.Agent(err, true))
                }
            } finally {
                team?.shutdown()
                delegationSession?.shutdown()
                if (activeTeam === team) activeTeam = null
                store.items().removeAll { it is UiItem.Typing }
                busy = false
                currentStepIndex = -1
                PhoneBridge.endJob()
                activeJob = null
                if (stoppedByUser || voiceStatus.text?.toString().orEmpty().startsWith("Stopping")) {
                    setVoiceStatus("", false)
                }
                stoppedByUser = false
                if (isNormal) SyncHooks.saved()
                // The browser card stays in the chat after a job so Corbin can still read or use the page.
                refreshSendState()
                notifyAndScroll()
                refreshOpenTasks()
                maybeShowPendingUpdate()
                val pending = pendingHandoffBotId
                if (pending != null && isNormal && store.mode == activeMode && !store.isIncognito()) {
                    pendingHandoffBotId = null
                    openHandoffChat(pending)
                }
            }
        }
    }

    /** True when the phone has a real internet connection right now. */
    private fun hasNetwork(): Boolean {
        return try {
            val cm = getSystemService(Context.CONNECTIVITY_SERVICE) as? android.net.ConnectivityManager ?: return true
            val net = cm.activeNetwork ?: return false
            val caps = cm.getNetworkCapabilities(net) ?: return false
            caps.hasCapability(android.net.NetworkCapabilities.NET_CAPABILITY_INTERNET)
        } catch (e: Exception) { false }
    }

    /** Starts an LRW run by itself only when due, Normal, idle and online. Never in Abliterated. */
    private fun maybeAutoStartLrw() {
        if (busy || isFinishing || isDestroyed) return
        if (store.isIncognito() || store.mode != Mode.NORMAL) return
        if (!hasNetwork()) return
        val ws = lrwStore.load()
        val sched = ws.optJSONObject("schedule") ?: return
        val now = System.currentTimeMillis()
        if (!LrwRules.isDue(sched, now)) return
        val line = LrwRules.autoStartLine(sched, now)
        // Mark today before the model call so a failed run cannot loop all day.
        sched.put("lastRunDay", LrwRules.dayKey(now))
        sched.put("lastRunAt", now)
        lrwStore.save(ws)
        sendInternal(
            inputText = "Run Local Reach Workshop",
            attachments = emptyList(),
            defaultPrompt = "",
            shownOverride = "Local Reach Workshop run",
            lrwRun = true,
            lrwTrigger = "auto",
            autoLine = line
        )
    }

    /** Shows the summary and steps of an automatic closed-app run when Corbin opens Rook. */
    private fun showAutoRunIfNew() {
        if (store.isIncognito() || store.mode != Mode.NORMAL) return
        val ws = lrwStore.load()
        val sched = ws.optJSONObject("schedule") ?: return
        val runs = ws.optJSONArray("runs") ?: return
        val last = runs.optJSONObject(runs.length() - 1) ?: return
        if (!last.optBoolean("auto", false)) return
        val at = last.optLong("at", 0L)
        if (at <= 0L || at <= sched.optLong("lastAutoShownAt", 0L)) return
        val whenText = java.text.SimpleDateFormat("MMM d, HH:mm", java.util.Locale.US).format(java.util.Date(at))
        val summary = last.optString("summary", "").trim()
        store.items().add(UiItem.Agent("Local Reach Workshop ran on its own at $whenText while Rook was closed.\n\n$summary"))
        val steps = last.optJSONArray("steps")
        if (steps != null) {
            for (i in 0 until steps.length()) {
                val st = steps.optJSONObject(i) ?: continue
                val state = when (st.optString("state")) {
                    "failed" -> StepState.FAILED
                    "running" -> StepState.RUNNING
                    else -> StepState.DONE
                }
                store.items().add(UiItem.Step(st.optString("label"), state, result = st.optString("detail"), raw = ""))
            }
        }
        sched.put("lastAutoShownAt", at)
        lrwStore.save(ws)
        adapter.notifyDataSetChanged()
        notifyAndScroll()
    }

    /** Scrolls the chat to the step row represented by a mesh node. */
    private fun handleShowStep(intent: Intent) {
        val wanted = intent.getIntExtra("show_step_index", -1)
        val label = intent.getStringExtra("step_label").orEmpty()
        intent.removeExtra("show_step_index")
        if (store.isIncognito() || store.mode != Mode.NORMAL) return
        val items = store.items()
        var stepCount = 0
        var match = -1
        for (i in items.indices) {
            val it = items[i]
            if (it is UiItem.Step) {
                if (wanted >= 0 && stepCount == wanted) { match = i; break }
                if (label.isNotBlank() && it.label.contains(label, ignoreCase = true)) { match = i; break }
                stepCount++
            }
        }
        if (match < 0) {
            for (i in items.indices.reversed()) {
                val it = items[i]
                if (it is UiItem.Step && (label.isBlank() || it.label.contains(label, ignoreCase = true))) { match = i; break }
            }
        }
        if (match >= 0) {
            adapter.notifyDataSetChanged()
            chatList.post { (chatList.layoutManager as? LinearLayoutManager)?.scrollToPositionWithOffset(match, 80) }
        } else {
            android.widget.Toast.makeText(this, "That step is in the latest run summary. Open Workflows > Mesh for details.", android.widget.Toast.LENGTH_LONG).show()
        }
    }

    /** Manual Run now button from the Local Reach Workshop screen. */
    private fun runLrwNow() {
        if (busy) {
            Toast.makeText(this, "Rook is finishing another turn. Try Run now again in a moment.", Toast.LENGTH_SHORT).show()
            return
        }
        if (store.isIncognito() || store.mode != Mode.NORMAL) return
        if (!hasNetwork()) {
            Toast.makeText(this, "No network. Local Reach Workshop needs the internet to find real leads.", Toast.LENGTH_LONG).show()
            return
        }
        sendInternal(
            inputText = "Run Local Reach Workshop",
            attachments = emptyList(),
            defaultPrompt = "",
            shownOverride = "Run Local Reach Workshop now",
            lrwRun = true,
            lrwTrigger = "manual"
        )
    }

    private fun imageFilesInFolder(): List<String> =
        fileStore.newestFirst().map { it.name }.filter { n ->
            n.substringAfterLast('.', "").lowercase() in setOf("png", "jpg", "jpeg", "webp", "gif", "bmp")
        }

    private fun imageMimeFor(name: String): String = when (name.substringAfterLast('.', "").lowercase()) {
        "png" -> "image/png"
        "webp" -> "image/webp"
        "gif" -> "image/gif"
        else -> "image/jpeg"
    }

    /**
     * Makes or edits a real picture file through the free image path, in both modes.
     * Abliterated stores nothing in memory and keeps its files in the temp folder (deleted on exit).
     */
    private fun startImageTurn(
        activeMode: Mode,
        shownText: String,
        modelText: String,
        attachments: List<Attachment>,
        kind: ImageRequests.Kind
    ) {
        val isNormal = activeMode == Mode.NORMAL
        val isEdit = kind == ImageRequests.Kind.EDIT
        val verb = if (isEdit) "edit" else "make"
        val attachment = if (isEdit) attachments.firstOrNull { it.base64 != null } else null
        val fileName = if (isEdit) ImageRequests.sourceFileForEdit(modelText, imageFilesInFolder()) else null
        val file = if (isEdit && attachment == null && fileName != null) fileStore.find(fileName) else null
        if (isEdit && attachment == null && file == null) {
            store.items().add(
                UiItem.Agent(
                    "Could not edit the picture. Failing step: source picture. Attach it with the paperclip or name a picture already in Rook's files folder (for example photo.jpg).",
                    true
                )
            )
            notifyAndScroll()
            return
        }
        val taskId = if (isNormal) memory.startTask(shownText) else null
        if (isNormal) memory.saveMessage("user", shownText)
        val shortAsk = ImageRequests.generatePrompt(modelText).replace(Regex("\\s+"), " ").take(72)
        val stepText = (if (isEdit) "Editing the picture: " else "Making the picture: ") + shortAsk
        store.items().add(UiItem.Step(stepText, StepState.RUNNING))
        val stepIndex = store.items().size - 1
        store.items().add(UiItem.Typing)
        busy = true
        refreshSendState()
        refreshOpenTasks()
        activeJob = lifecycleScope.launch {
            fun finishStep(ok: Boolean) {
                if (store.mode == activeMode && stepIndex in store.items().indices) {
                    store.items()[stepIndex] = UiItem.Step(stepText, if (ok) StepState.DONE else StepState.FAILED)
                    adapter.notifyItemChanged(stepIndex)
                }
            }
            fun fail(message: String) {
                finishStep(false)
                if (isNormal) memory.finishTask(taskId, TaskStatus.FAILED, message)
                if (store.mode == activeMode) {
                    store.items().add(UiItem.Agent(message, true))
                    notifyAndScroll()
                }
            }
            try {
                val (width, height) = ImageRequests.sizeFor(modelText)
                var sourceBytes: ByteArray? = null
                var sourceMime = ""
                var sourceName = ""
                if (isEdit) {
                    sourceName = if (attachment != null) attachment.name else file!!.name
                    sourceMime = if (attachment != null) imageMimeFor(attachment.name) else ImageGen.mimeForName(file!!.name)
                    sourceBytes = try {
                        withContext(Dispatchers.IO) {
                            if (attachment != null) Base64.decode(attachment.base64, Base64.DEFAULT) else file!!.readBytes()
                        }
                    } catch (e: CancellationException) {
                        throw e
                    } catch (e: Exception) {
                        fail("Could not edit the picture. Failing step: reading the source picture. ${e.message ?: "unknown error"}")
                        return@launch
                    }
                    if (sourceBytes!!.isEmpty()) {
                        fail("Could not edit the picture. Failing step: reading the source picture. That picture is empty.")
                        return@launch
                    }
                    if (sourceBytes.size > 8 * 1024 * 1024) {
                        fail("Could not edit the picture. Failing step: reading the source picture. That picture is too large to edit (over 8 MB).")
                        return@launch
                    }
                }
                val prompt = if (isEdit) {
                    try {
                        val source = Attachment(sourceName, sourceMime, base64 = Base64.encodeToString(sourceBytes, Base64.NO_WRAP))
                        withContext(Dispatchers.IO) { ImageGen.editPrompt(modelText, source) }
                    } catch (e: CancellationException) {
                        throw e
                    } catch (e: Exception) {
                        fail("Could not edit the picture. Failing step: understanding the edit instruction. ${e.message ?: "unknown error"}")
                        return@launch
                    }
                } else {
                    ImageRequests.generatePrompt(modelText)
                }
                val bytes = try {
                    withContext(Dispatchers.IO) { ImageGen.fetch(prompt, width = width, height = height) }
                } catch (e: CancellationException) {
                    throw e
                } catch (e: Exception) {
                    if (e.message == ImageGen.REFUSED_LINE) fail(e.message!!) else fail("Could not $verb the picture. Failing step: image generation. ${e.message ?: "unknown error"}")
                    return@launch
                }
                val madeName = ImageRequests.fileNameFor(modelText, isEdit, sourceName)
                val made = try {
                    withContext(Dispatchers.IO) { fileStore.saveImageBytes(madeName, bytes) }
                } catch (e: CancellationException) {
                    throw e
                } catch (e: Exception) {
                    fail("Could not save the picture. Failing step: saving the file. ${e.message ?: "unknown error"}")
                    return@launch
                }
                if (!made.ok || made.file == null) {
                    fail("Could not save the picture. Failing step: saving the file. ${made.message.removePrefix("Error: ")}")
                    return@launch
                }
                finishStep(true)
                offerMadeFile(made.file)
                val line = if (isNormal) {
                    if (isEdit) "Here is the edited picture: ${made.file.name}" else "Here is the picture: ${made.file.name}"
                } else {
                    "Picture ${made.file.name} came from the free Pollinations image service (${Endpoints.POLLINATIONS_MODEL}). Nothing is saved to memory, and the file is deleted when you leave Abliterated mode."
                }
                if (store.mode == activeMode) {
                    store.history().add(ChatMessage("assistant", line))
                    store.items().add(UiItem.Agent(line))
                    speakFinalAnswer(if (isNormal) "Here is the picture." else "Picture made.")
                }
                if (isNormal) {
                    memory.saveMessage("assistant", line)
                    memory.finishTask(taskId, TaskStatus.DONE, "Answered.")
                }
            } catch (e: CancellationException) {
                finishStep(false)
                if (isNormal) memory.finishTask(taskId, TaskStatus.FAILED, if (stoppedByUser) "Stopped by STOP." else "Cancelled.")
                if (stoppedByUser && store.mode == activeMode) {
                    store.items().add(UiItem.Agent("Stopped by STOP.", true))
                    notifyAndScroll()
                }
                throw e
            } catch (e: Exception) {
                fail("Could not $verb the picture. Failing step: image generation. ${e.message ?: "unknown error"}")
            } finally {
                store.items().removeAll { it is UiItem.Typing }
                busy = false
                activeJob = null
                if (stoppedByUser || voiceStatus.text?.toString().orEmpty().startsWith("Stopping")) setVoiceStatus("", false)
                stoppedByUser = false
                if (isNormal) SyncHooks.saved()
                refreshSendState()
                notifyAndScroll()
                refreshOpenTasks()
            }
        }
    }

    private fun debugJobFast(): Boolean = BuildConfig.DEBUG && BuildConfig.MOCK_BASE_URL.isNotBlank()

    private suspend fun ensureTimerNotificationPermission(): Boolean {
        if (Build.VERSION.SDK_INT < 33) return Notifier.canNotify(this)
        if (ContextCompat.checkSelfPermission(this, Manifest.permission.POST_NOTIFICATIONS) == PackageManager.PERMISSION_GRANTED) return true
        if (JobPrefs.notifAsked(this)) return false
        JobPrefs.setNotifAsked(this)
        setVoiceStatus("Rook needs notification permission to show your reminder. Allow it in the Android prompt.", false)
        return ensureNotificationPermission()
    }

    private suspend fun ensureJobNotificationPermission(): Boolean {
        if (Build.VERSION.SDK_INT < 33) return Notifier.canNotify(this)
        if (ContextCompat.checkSelfPermission(this, Manifest.permission.POST_NOTIFICATIONS) == PackageManager.PERMISSION_GRANTED) return true
        if (JobPrefs.notifAsked(this)) return false
        JobPrefs.setNotifAsked(this)
        setVoiceStatus("Rook needs notification permission to tell you when a job ends. Allow it in the Android prompt.", false)
        return ensureNotificationPermission()
    }

    private fun safeLog(msg: String) {
        try {
            Log.i("RookTool", msg)
        } catch (e: Exception) {
        }
    }

    private fun notifyAndScroll() {
        adapter.animateLast = true
        adapter.notifyDataSetChanged()
        scrollToBottom()
    }

    private fun scrollToBottom() {
        val count = adapter.itemCount
        if (count > 0) {
            chatList.post {
                chatList.scrollToPosition(count - 1)
                jumpLatestButton?.visibility = View.GONE
            }
        }
    }
    /** Long-press Save result: keep the finished answer in the active bot's Library. */
    private fun saveResultToLibrary(answer: String) {
        val clean = answer.trim()
        if (store.mode != Mode.NORMAL || store.isIncognito()) {
            Toast.makeText(this, "Save result is off in Abliterated mode.", Toast.LENGTH_SHORT).show()
            return
        }
        if (clean.isEmpty()) { Toast.makeText(this, "There is nothing to save.", Toast.LENGTH_SHORT).show(); return }
        val bot = activeBot
        try {
            db.addLibrary(bot.id, LibraryRules.RESULT, LibraryRules.titleFromText(clean), clean, LibraryRules.previewLine(clean), System.currentTimeMillis())
            SyncHooks.saved()
            Toast.makeText(this, "Saved result in ${bot.name}'s Library.", Toast.LENGTH_SHORT).show()
        } catch (e: Exception) {
            Toast.makeText(this, "Could not save the result.", Toast.LENGTH_SHORT).show()
        }
    }

    /** Long-press Share on a finished answer: make a public GitHub Pages page and show the link only inside the app. */
    private fun sharePageFromAnswer(answer: String) {
        if (store.mode != Mode.NORMAL || store.isIncognito()) {
            Toast.makeText(this, "Share is off in Abliterated mode.", Toast.LENGTH_SHORT).show()
            return
        }
        val clean = answer.trim()
        if (clean.isEmpty()) { Toast.makeText(this, "There is nothing to share.", Toast.LENGTH_SHORT).show(); return }
        val publishBlock = try { AutoReviewRules.evaluatePublicPage(db.autoRules()) } catch (e: Exception) { null }
        if (publishBlock != null) {
            try { db.addAutoRunLog(System.currentTimeMillis(), publishBlock.name, "Publish a public page", "denied") } catch (e: Exception) { }
            val line = AutoReviewRules.stepLine(publishBlock.name, AutoReviewRules.DENY)
            val msg = AutoReviewRules.denyLine(publishBlock.name, "the page was not published.")
            runOnUiThread {
                store.items().add(UiItem.Step(line, StepState.FAILED))
                store.items().add(UiItem.Agent(msg, true))
                notifyAndScroll()
            }
            Toast.makeText(this, msg, Toast.LENGTH_LONG).show()
            return
        }
        Toast.makeText(this, "Making page...", Toast.LENGTH_SHORT).show()
        val pageBotId = activeBot.id
        lifecycleScope.launch {
            val pages = SharedPagesStore(File(filesDir, "shared_pages.json"))
            val draft = SharePages.createDraft(clean)
            // Keep the content on this phone before any network call, so a failed publish never loses it.
            pages.upsert(draft)
            val service = PagesService()
            val out = withContext(Dispatchers.IO) { SharePages.publish(draft, service) }
            pages.upsert(out)
            if (out.published && out.url.isNotBlank() && store.mode == Mode.NORMAL && !store.isIncognito()) {
                try {
                    db.addLibrary(pageBotId, LibraryRules.PAGE, LibraryRules.titleFromText(clean), out.url, out.url, System.currentTimeMillis())
                    SyncHooks.saved()
                } catch (e: Exception) { }
            }
            if (store.mode == Mode.NORMAL) showSharePageDialog(out)
        }
    }

    private fun showSharePageDialog(page: SharedPage) {
        if (page.published && page.url.isNotBlank()) {
            val d = AlertDialog.Builder(this)
                .setTitle("Page published")
                .setMessage("Public link:\n" + page.url + "\n\nAnyone with this link can open the page. The link is shown only here to you.")
                .setPositiveButton("Copy link") { _, _ -> copyPageLink(page.url) }
                .setNegativeButton("Remove page") { _, _ -> removeSharedPage(page) }
                .setNeutralButton("Open link") { _, _ ->
                    try { startActivity(Intent(Intent.ACTION_VIEW, Uri.parse(page.url))) }
                    catch (e: Exception) { Toast.makeText(this, "Could not open the browser.", Toast.LENGTH_SHORT).show() }
                }
                .create()
            d.setOnDismissListener {
                Toast.makeText(this, "The link is in Shared pages in the menu.", Toast.LENGTH_SHORT).show()
            }
            styleAlert(d)
            d.show()
        } else {
            val msg = if (page.error.isNotBlank()) page.error else "Could not publish the page. The content is saved on this phone."
            val d = AlertDialog.Builder(this)
                .setTitle("Could not publish page")
                .setMessage(msg + "\n\nA saved copy is in Shared pages in the menu.")
                .setPositiveButton("OK", null)
                .setNeutralButton("Shared pages") { _, _ -> openMenuActivity(SharedPagesActivity::class.java) }
                .create()
            styleAlert(d)
            d.show()
        }
    }

    private fun copyPageLink(url: String) {
        val cm = getSystemService(Context.CLIPBOARD_SERVICE) as? ClipboardManager ?: return
        cm.setPrimaryClip(ClipData.newPlainText("Rook page link", url))
        Toast.makeText(this, "Link copied.", Toast.LENGTH_SHORT).show()
    }

    private fun removeSharedPage(page: SharedPage) {
        lifecycleScope.launch {
            val pages = SharedPagesStore(File(filesDir, "shared_pages.json"))
            val service = PagesService()
            val out = withContext(Dispatchers.IO) { SharePages.remove(page, service) }
            if (out.error.startsWith(SharePages.REMOVE_FAILED_PREFIX)) {
                pages.upsert(out)
                val d = AlertDialog.Builder(this@MainActivity)
                    .setTitle("Could not remove page")
                    .setMessage(out.error)
                    .setPositiveButton("OK", null)
                    .create()
                styleAlert(d)
                d.show()
            } else {
                pages.remove(page.id)
                val d = AlertDialog.Builder(this@MainActivity)
                    .setTitle("Page removed")
                    .setMessage("The page file was deleted. The public link no longer works.")
                    .setPositiveButton("OK", null)
                    .setNeutralButton("Open link") { _, _ ->
                        try { startActivity(Intent(Intent.ACTION_VIEW, Uri.parse(PageRules.afterRemoveUrl(page.url)))) }
                        catch (e: Exception) { Toast.makeText(this@MainActivity, "Could not open the browser.", Toast.LENGTH_SHORT).show() }
                    }
                    .create()
                styleAlert(d)
                d.show()
            }
        }
    }

}
