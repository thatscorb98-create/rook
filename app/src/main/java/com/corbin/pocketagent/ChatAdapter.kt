package com.corbin.pocketagent

import android.content.res.ColorStateList
import android.graphics.BitmapFactory
import android.graphics.Typeface
import android.graphics.drawable.GradientDrawable
import android.text.SpannableString
import android.text.Spanned
import android.text.style.BackgroundColorSpan
import android.view.Gravity
import android.view.LayoutInflater
import android.view.View
import android.view.ViewGroup
import android.widget.Button
import android.widget.EditText
import android.widget.FrameLayout
import android.widget.ImageButton
import android.widget.ImageView
import android.widget.LinearLayout
import android.widget.PopupWindow
import android.widget.TextView
import androidx.recyclerview.widget.RecyclerView
import java.io.File

class ChatAdapter : RecyclerView.Adapter<RecyclerView.ViewHolder>() {
    private var items: MutableList<UiItem> = mutableListOf()
    private var palette: Palette = Palettes.NORMAL

    /** Piece 74: find-in-chat query. Matching words get a highlight; empty query leaves text plain. */
    var findQuery: String = ""

    private fun highlighted(text: String): CharSequence {
        val q = findQuery.trim()
        if (q.isEmpty() || text.isEmpty()) return text
        val out = SpannableString(text)
        val hay = text.lowercase(java.util.Locale.US)
        val needle = q.lowercase(java.util.Locale.US)
        var from = 0
        while (from <= hay.length - needle.length) {
            val at = hay.indexOf(needle, from)
            if (at < 0) break
            out.setSpan(BackgroundColorSpan(0x99F5C542.toInt()), at, at + needle.length, Spanned.SPAN_EXCLUSIVE_EXCLUSIVE)
            from = at + needle.length.coerceAtLeast(1)
        }
        return out
    }

    /** Called when Corbin taps Answer on an ask card. */
    var onAskAnswer: ((Long, String) -> Unit)? = null

    /** Called when Corbin taps Approve (true) or Deny (false) on an approval card. */
    var onApprovalDecide: ((Long, Boolean) -> Unit)? = null
    /** Piece 78: called when Corbin taps Always allow this on an approval card. */
    var onApprovalAlways: ((Long) -> Unit)? = null

    /** Called when Corbin taps a hand-off line; opens that bot's chat. */
    var onOpenHandoff: ((Long) -> Unit)? = null

    /** Piece 81: draft card actions. Only Send sends; Edit saves the new body. */
    var onMachineRetry: ((Long, Boolean) -> Unit)? = null
    var onHandoffCancel: ((String) -> Unit)? = null
    var onDraftEdit: ((String, String) -> Unit)? = null
    var onDraftSend: ((String) -> Unit)? = null
    var onDraftDiscard: ((String) -> Unit)? = null
    var onDraftSecret: ((String, String) -> Unit)? = null
    private var editingDraftId: String? = null

    /** Live browser card actions: take over, finish taking over, expand, and attach the WebView slot. */
    var onBrowserTakeOver: (() -> Unit)? = null
    var onBrowserDone: (() -> Unit)? = null
    var onBrowserExpand: (() -> Unit)? = null
    var onVaultFill: (() -> Unit)? = null
    var onBrowserSlot: ((FrameLayout?) -> Unit)? = null
    var onBrowserRecycled: ((FrameLayout?) -> Unit)? = null

    /** Called when Corbin taps the button on a phone setup card. */
    var onOpenPhoneSettings: (() -> Unit)? = null

    /** Called when Corbin taps View or a file card. Files always open in Rook's viewer. */
    var onOpenFile: ((String) -> Unit)? = null
    var onShareFile: ((String) -> Unit)? = null

    /** Called when Corbin taps Extract table or Summarize sheet on a spreadsheet card. action is "extract" or "summarize". */
    var onSheetAction: ((String, String) -> Unit)? = null

    /** Called when Corbin taps an empty-state suggestion. */
    var onSuggestion: ((String) -> Unit)? = null

    /** Called when Corbin picks Save as skill in the long-press menu on a finished reply. */
    var onSaveSkill: ((SkillDraft) -> Unit)? = null

    /** Called when Corbin taps Save or No on the green skill offer line under a reply. */
    var onOfferSkillSave: ((Int, SkillDraft) -> Unit)? = null
    var onOfferSkillDismiss: ((Int) -> Unit)? = null

    /** Suggestion card buttons. Add opens the prefilled routine form; Dismiss removes it. */
    var onSuggestionAdd: ((Long) -> Unit)? = null
    var onSuggestionDismiss: ((Long) -> Unit)? = null

    /** Bubble long-press menu callbacks. */
    var onCopyText: ((String) -> Unit)? = null
    var onRetryItem: ((Int) -> Unit)? = null
    var onShareText: ((String) -> Unit)? = null
    /** Called when Corbin picks Share on a finished answer to make a public page. */
    var onSharePage: ((String) -> Unit)? = null
    /** Called when Corbin picks Save result on a finished answer. */
    var onSaveResult: ((String) -> Unit)? = null
    var onDeleteItem: ((Int) -> Unit)? = null
    /** Piece 65: one-tap switch to a vision model from the cannot-look line. */
    var onVisionSwitch: ((String) -> Unit)? = null

    /** Finds a file so picture cards can show their picture. */
    var imageLoader: ((String) -> File?)? = null
    /** Piece 69: chat video card callbacks. */
    var onOpenVideoSettings: (() -> Unit)? = null
    var onVideoSave: ((String) -> Unit)? = null
    var onVideoShare: ((String) -> Unit)? = null
    var onVideoOpen: ((String) -> Unit)? = null

    /** Gives file cards their kind, size and a short preview. */
    var previewLoader: ((String) -> FilePreview?)? = null

    /** Set by the owner before notifyDataSetChanged so the newest card slides in. */
    var animateLast: Boolean = false

    /** Uses the list directly, so the owner (SessionStore) controls the data. */
    fun bind(newItems: MutableList<UiItem>) {
        items = newItems
        notifyDataSetChanged()
    }

    fun setPalette(p: Palette) {
        palette = p
        notifyDataSetChanged()
    }

    fun lastIndex(): Int = items.size - 1

    override fun getItemCount(): Int = items.size

    override fun getItemViewType(position: Int): Int = when (items[position]) {
        is UiItem.User -> 0
        is UiItem.Agent -> 1
        is UiItem.Step -> 2
        is UiItem.Ask -> 3
        is UiItem.PhoneSetup -> 4
        is UiItem.FileOffer -> 5
        is UiItem.Welcome -> 6
        is UiItem.Suggestion -> 8
        is UiItem.Approval -> 9
        is UiItem.Browser -> 10
        is UiItem.Handoff -> 11
        is UiItem.ClockCard -> 12
        is UiItem.Day -> 13
        is UiItem.VideoCard -> 14
        is UiItem.Draft -> 15
        UiItem.Typing -> 7
    }

    override fun onCreateViewHolder(parent: ViewGroup, viewType: Int): RecyclerView.ViewHolder {
        if (viewType == 13) {
            val tv = TextView(parent.context).apply {
                layoutParams = RecyclerView.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.WRAP_CONTENT)
                gravity = Gravity.CENTER
                textSize = 11f
                letterSpacing = 0.08f
                setPadding(0, (14 * resources.displayMetrics.density).toInt(), 0, (4 * resources.displayMetrics.density).toInt())
            }
            return object : RecyclerView.ViewHolder(tv) {}
        }
        val inflater = LayoutInflater.from(parent.context)
        val layout = when (viewType) {
            0 -> R.layout.item_user
            1 -> R.layout.item_agent
            2 -> R.layout.item_step
            3 -> R.layout.item_ask
            4 -> R.layout.item_phone_setup
            5 -> R.layout.item_file_offer
            6 -> R.layout.item_welcome
            8 -> R.layout.item_suggestion
            9 -> R.layout.item_approval
            10 -> R.layout.item_browser_card
            11 -> R.layout.item_handoff
            12 -> R.layout.item_clock
            14 -> R.layout.item_video_card
            15 -> R.layout.item_draft_card
            else -> R.layout.item_typing
        }
        val view = inflater.inflate(layout, parent, false)
        return object : RecyclerView.ViewHolder(view) {}
    }

    override fun onViewRecycled(holder: RecyclerView.ViewHolder) {
        super.onViewRecycled(holder)
        holder.itemView.findViewById<FrameLayout?>(R.id.browserSlot)?.let { onBrowserRecycled?.invoke(it) }
    }

    private fun isImageName(name: String): Boolean =
        name.substringAfterLast('.', "").lowercase() in setOf("png", "jpg", "jpeg", "webp", "gif", "bmp")

    private fun tint(v: ImageView, color: Int) {
        v.imageTintList = ColorStateList.valueOf(color)
    }

    /** Long-press on a bubble opens the anchored popup menu. No text selection, no change to a normal tap. */
    private fun attachLongPress(card: View, item: UiItem, holder: RecyclerView.ViewHolder) {
        card.isLongClickable = true
        card.setOnLongClickListener {
            val pos = holder.bindingAdapterPosition
            if (pos == RecyclerView.NO_POSITION) return@setOnLongClickListener true
            showBubbleMenu(card, item, pos)
            true
        }
    }

    private fun iconFor(action: BubbleAction): Int = when (action) {
        BubbleAction.COPY -> R.drawable.ic_file
        BubbleAction.SAVE_SKILL -> R.drawable.ic_star
        BubbleAction.SAVE_RESULT -> R.drawable.ic_library
        BubbleAction.RETRY -> R.drawable.ic_clock
        BubbleAction.SHARE -> R.drawable.ic_share
        BubbleAction.DELETE -> R.drawable.ic_trash
    }

    private fun showBubbleMenu(anchor: View, item: UiItem, position: Int) {
        val ctx = anchor.context
        val d = ctx.resources.displayMetrics.density
        fun dp(v: Int) = (v * d).toInt()
        val box = LinearLayout(ctx).apply {
            orientation = LinearLayout.VERTICAL
            setPadding(dp(6), dp(6), dp(6), dp(6))
            background = Ui.pressable(Ui.cardBackground(d, palette.cardTop, palette.cardBottom, palette.cardStroke, 18f), 0x22FFFFFF)
        }
        Ui.elevate(box, d, 6f, palette.glow)
        val popup = PopupWindow(box, ViewGroup.LayoutParams.WRAP_CONTENT, ViewGroup.LayoutParams.WRAP_CONTENT, true)
        popup.isOutsideTouchable = true
        popup.elevation = 8f * d
        for (action in BubbleRules.actionsFor(item, !palette.showIncognitoBadge)) {
            val row = LinearLayout(ctx).apply {
                orientation = LinearLayout.HORIZONTAL
                gravity = Gravity.CENTER_VERTICAL
                setPadding(dp(10), dp(9), dp(18), dp(9))
                isClickable = true
            }
            val icon = ImageView(ctx).apply {
                setImageResource(iconFor(action))
                imageTintList = ColorStateList.valueOf(palette.accentTop)
            }
            row.addView(icon, LinearLayout.LayoutParams(dp(24), dp(24)))
            val label = TextView(ctx).apply {
                text = BubbleRules.label(action)
                textSize = 14f
                setTextColor(palette.textOnCard)
                setPadding(dp(12), 0, 0, 0)
                setTypeface(typeface, Typeface.NORMAL)
            }
            row.addView(label, LinearLayout.LayoutParams(0, ViewGroup.LayoutParams.WRAP_CONTENT, 1f))
            row.setOnClickListener {
                popup.dismiss()
                val text = when (item) {
                    is UiItem.User -> if (item.attachName != null) "${item.text}\n[Attached: ${item.attachName}]".trim() else item.text
                    is UiItem.Agent -> item.text
                    else -> ""
                }
                when (action) {
                    BubbleAction.COPY -> onCopyText?.invoke(text)
                    BubbleAction.SAVE_SKILL -> BubbleRules.skillDraft(items, position)?.let { onSaveSkill?.invoke(it) }
                    BubbleAction.SAVE_RESULT -> onSaveResult?.invoke(text)
                    BubbleAction.RETRY -> onRetryItem?.invoke(position)
                    BubbleAction.SHARE -> if (item is UiItem.Agent) onSharePage?.invoke(text) else onShareText?.invoke(text)
                    BubbleAction.DELETE -> onDeleteItem?.invoke(position)
                }
            }
            box.addView(row)
        }
        // Measure the popup, then place it right below the bubble; flip above if it would run off screen.
        val spec = View.MeasureSpec.makeMeasureSpec(0, View.MeasureSpec.UNSPECIFIED)
        box.measure(spec, spec)
        val w = box.measuredWidth
        val h = box.measuredHeight
        val dm = ctx.resources.displayMetrics
        val loc = IntArray(2)
        anchor.getLocationOnScreen(loc)
        val below = loc[1] + anchor.height + dp(2)
        val y = if (below + h + dp(8) <= dm.heightPixels) below else (loc[1] - h - dp(2)).coerceAtLeast(dp(8))
        val x = (loc[0] + dp(4)).coerceIn(dp(8), (dm.widthPixels - w - dp(8)).coerceAtLeast(dp(8)))
        popup.showAtLocation(anchor, Gravity.NO_GRAVITY, x, y)
    }

    private fun bindBrowser(holder: RecyclerView.ViewHolder, item: UiItem.Browser, attachSlot: Boolean) {
                val density = holder.itemView.resources.displayMetrics.density
                val card = holder.itemView.findViewById<LinearLayout>(R.id.browserCard)
                card.background = Ui.cardBackground(density, palette.cardTop, palette.cardBottom, palette.cardStroke, 18f)
                Ui.elevate(card, density, 1f, null)
                holder.itemView.findViewById<ImageView>(R.id.browserIcon).imageTintList = ColorStateList.valueOf(palette.accentTop)
                val status = holder.itemView.findViewById<TextView>(R.id.browserStatus)
                status.text = item.status
                status.setTextColor(palette.textOnCard)
                val action = holder.itemView.findViewById<TextView>(R.id.browserAction)
                if (item.action.isBlank()) {
                    action.visibility = View.GONE
                } else {
                    action.visibility = View.VISIBLE
                    action.text = item.action
                    action.setTextColor(palette.accentTop)
                }
                val fillBar = holder.itemView.findViewById<LinearLayout>(R.id.vaultFillBar)
                val fillSite = holder.itemView.findViewById<TextView>(R.id.vaultFillSite)
                val fillButton = holder.itemView.findViewById<Button>(R.id.vaultFillButton)
                if (item.fillSite.isNotBlank()) {
                    fillBar.visibility = View.VISIBLE
                    fillSite.text = if (item.fillMatch) "Saved login for ${item.fillSite}" else "Saved logins"
                    fillSite.setTextColor(palette.textSecondary)
                    fillButton.text = VaultRules.FILL_LABEL
                    Ui.primaryButton(fillButton, palette, density, 12f)
                    fillButton.setOnClickListener { onVaultFill?.invoke() }
                } else {
                    fillBar.visibility = View.GONE
                    fillButton.setOnClickListener(null)
                }
                val slot = holder.itemView.findViewById<FrameLayout>(R.id.browserSlot)
                slot.background = Ui.rounded(density, palette.stepFill, palette.cardStroke, 1f, 12f)
                slot.clipToOutline = true
                slot.outlineProvider = android.view.ViewOutlineProvider.BACKGROUND
                slot.contentDescription = "Live web page"
                val expand = holder.itemView.findViewById<ImageButton>(R.id.browserExpand)
                Ui.iconButton(expand, palette, density)
                expand.contentDescription = "Open browser full screen"
                expand.setOnClickListener { onBrowserExpand?.invoke() }
                val take = holder.itemView.findViewById<Button>(R.id.browserTakeOver)
                val done = holder.itemView.findViewById<Button>(R.id.browserDone)
                take.stateListAnimator = null
                done.stateListAnimator = null
                take.text = "Take over"
                done.text = "I'm done in"
                if (item.takenOver) {
                    take.visibility = View.GONE
                    done.visibility = View.VISIBLE
                    Ui.primaryButton(done, palette, density, 12f)
                    done.isEnabled = true
                    done.alpha = 1f
                    done.setOnClickListener { onBrowserDone?.invoke() }
                } else {
                    take.visibility = View.VISIBLE
                    Ui.primaryButton(take, palette, density, 12f)
                    take.isEnabled = true
                    take.alpha = 1f
                    take.setOnClickListener { onBrowserTakeOver?.invoke() }
                    done.visibility = View.VISIBLE
                    Ui.quietButton(done, palette, density, 12f)
                    done.isEnabled = false
                    done.alpha = 0.45f
                    done.setOnClickListener(null)
                }
                if (attachSlot) onBrowserSlot?.invoke(slot)
                }

    override fun onBindViewHolder(holder: RecyclerView.ViewHolder, position: Int, payloads: MutableList<Any>) {
        if (payloads.contains("browser")) {
            val item = items[position]
            if (item is UiItem.Browser) {
                bindBrowser(holder, item, false)
                return
            }
        }
        super.onBindViewHolder(holder, position, payloads)
    }

    override fun onBindViewHolder(holder: RecyclerView.ViewHolder, position: Int) {
        val density = holder.itemView.resources.displayMetrics.density
        val item = items[position]
        holder.itemView.alpha = 1f
        holder.itemView.translationY = 0f
        if (animateLast && position == items.size - 1 && item !is UiItem.Welcome) {
            animateLast = false
            holder.itemView.alpha = 0f
            holder.itemView.translationY = 12f * density
            holder.itemView.animate().alpha(1f).translationY(0f).setDuration(Ui.MOTION_SLOW).start()
        }
        when (item) {
            is UiItem.User -> {
                val card = holder.itemView.findViewById<LinearLayout>(R.id.card)
                card.background = Ui.cardBackground(density, palette.userTop, palette.userBottom, palette.userStroke, 20f)
                Ui.elevate(card, density, 3f, palette.glow)
                val uav = holder.itemView.findViewById<TextView?>(R.id.userAvatar)
                if (uav != null) {
                    uav.text = "You"
                    uav.textSize = 9f
                    uav.gravity = Gravity.CENTER
                    uav.setTextColor(palette.textOnUser)
                    uav.background = Ui.rounded(density, palette.userTop, palette.userStroke, 1f, 13f)
                }
                val utime = holder.itemView.findViewById<TextView?>(R.id.userTime)
                if (utime != null) {
                    if (item.at > 0L) {
                        utime.visibility = View.VISIBLE
                        utime.text = java.text.SimpleDateFormat("h:mm a", java.util.Locale.US).format(java.util.Date(item.at))
                        utime.setTextColor(palette.textOnUser)
                        utime.alpha = 0.72f
                    } else utime.visibility = View.GONE
                }
                val tv = holder.itemView.findViewById<TextView>(R.id.messageText)
                tv.text = highlighted(item.text)
                tv.visibility = if (item.text.isBlank()) View.GONE else View.VISIBLE
                tv.setTextColor(palette.textOnUser)
                tv.setTextIsSelectable(false)
                val row = holder.itemView.findViewById<LinearLayout>(R.id.userAttachRow)
                row.removeAllViews()
                val shownAtts = item.attachments.filter { !it.hidden }
                if (shownAtts.isNotEmpty()) {
                    row.visibility = View.VISIBLE
                    for (a in shownAtts) {
                        val ar = LinearLayout(holder.itemView.context).apply {
                            orientation = LinearLayout.HORIZONTAL
                            gravity = Gravity.CENTER_VERTICAL
                            setPadding((8 * density).toInt(), (6 * density).toInt(), (8 * density).toInt(), (6 * density).toInt())
                            background = Ui.rounded(density, palette.stepFill, palette.userStroke, 1f, 10f)
                        }
                        val thumb = ImageView(holder.itemView.context)
                        val picFile = if (a.kind == AttachmentKind.IMAGE && a.savedName.isNotBlank()) imageLoader?.invoke(a.savedName) else null
                        val bmp = if (picFile != null && picFile.isFile) runCatching {
                            val opts = BitmapFactory.Options().apply { inSampleSize = 4 }
                            BitmapFactory.decodeFile(picFile.absolutePath, opts)
                        }.getOrNull() else null
                        if (bmp != null) {
                            thumb.setImageBitmap(bmp)
                            thumb.scaleType = ImageView.ScaleType.CENTER_CROP
                            thumb.clipToOutline = true
                            thumb.outlineProvider = android.view.ViewOutlineProvider.BACKGROUND
                            thumb.background = Ui.rounded(density, palette.stepFill, palette.cardStroke, 1f, 8f)
                        } else {
                            thumb.setImageResource(if (a.kind == AttachmentKind.IMAGE) R.drawable.ic_library else R.drawable.ic_file)
                            thumb.imageTintList = ColorStateList.valueOf(palette.accentTop)
                            thumb.setPadding((8 * density).toInt(), (8 * density).toInt(), (8 * density).toInt(), (8 * density).toInt())
                            thumb.background = Ui.rounded(density, palette.badgeFill, palette.cardStroke, 1f, 8f)
                        }
                        ar.addView(thumb, LinearLayout.LayoutParams((44 * density).toInt(), (44 * density).toInt()).apply { marginEnd = (9 * density).toInt() })
                        val meta = LinearLayout(holder.itemView.context).apply { orientation = LinearLayout.VERTICAL }
                        val nm = TextView(holder.itemView.context).apply {
                            text = a.name
                            textSize = 12.5f
                            setTypeface(typeface, Typeface.BOLD)
                            setTextColor(palette.textOnUser)
                            maxLines = 2
                            ellipsize = android.text.TextUtils.TruncateAt.END
                        }
                        val subBits = listOfNotNull(
                            when (a.kind) {
                                AttachmentKind.IMAGE -> "Image"
                                AttachmentKind.PDF -> "PDF document"
                                AttachmentKind.AUDIO -> "Voice note"
                                AttachmentKind.VIDEO -> "Video"
                                AttachmentKind.DOC -> "Document"
                                AttachmentKind.TEXT -> "Text file"
                                else -> "File"
                            },
                            MediaRules.sizeLabel(if (a.bytes > 0L) a.bytes else 0L)
                        ).joinToString(" \u00B7 ")
                        val sub = TextView(holder.itemView.context).apply {
                            text = subBits
                            textSize = 11f
                            setTextColor(palette.textSecondary)
                        }
                        meta.addView(nm)
                        meta.addView(sub)
                        ar.addView(meta, LinearLayout.LayoutParams(0, ViewGroup.LayoutParams.WRAP_CONTENT, 1f))
                        val widthPx = holder.itemView.resources.displayMetrics.widthPixels
                        val cardW = (widthPx * 0.62f).toInt().coerceAtMost((260 * density).toInt())
                        row.addView(ar, LinearLayout.LayoutParams(cardW, ViewGroup.LayoutParams.WRAP_CONTENT).apply { topMargin = if (row.childCount == 0) 0 else (6 * density).toInt() })
                    }
                } else {
                    row.visibility = View.GONE
                }
                attachLongPress(card, item, holder)
            }
            is UiItem.Agent -> {
                val card = holder.itemView.findViewById<LinearLayout>(R.id.card)
                card.background = Ui.cardBackground(density, palette.cardTop, palette.cardBottom, palette.cardStroke, 20f)
                Ui.elevate(card, density, 2.5f, palette.glow)
                val aav = holder.itemView.findViewById<TextView?>(R.id.agentAvatar)
                if (aav != null) {
                    aav.text = "RO"
                    aav.textSize = 9.5f
                    aav.gravity = Gravity.CENTER
                    aav.setTextColor(palette.accentTop)
                    aav.background = Ui.gradient(density, palette.cardTop, palette.cardBottom, palette.cardStroke, 1f, 14f)
                }
                val atime = holder.itemView.findViewById<TextView?>(R.id.agentTime)
                if (atime != null) {
                    if (item.at > 0L) {
                        atime.visibility = View.VISIBLE
                        atime.text = java.text.SimpleDateFormat("h:mm a", java.util.Locale.US).format(java.util.Date(item.at))
                        atime.setTextColor(palette.textSecondary)
                    } else atime.visibility = View.GONE
                }
                val tv = holder.itemView.findViewById<TextView>(R.id.messageText)
                val md = holder.itemView.findViewById<LinearLayout>(R.id.agentMarkdown)
                val hasMd = !item.isError && MarkdownViewer.hasMarkdown(item.text)
                val cardLp = card.layoutParams
                cardLp.width = if (hasMd) ViewGroup.LayoutParams.MATCH_PARENT else ViewGroup.LayoutParams.WRAP_CONTENT
                card.layoutParams = cardLp
                if (hasMd) {
                    tv.visibility = View.GONE
                    md.visibility = View.VISIBLE
                    MarkdownUi.render(md, item.text, palette, density, true)
                } else {
                    md.visibility = View.GONE
                    md.removeAllViews()
                    tv.visibility = View.VISIBLE
                    tv.text = highlighted(item.text)
                    tv.setTextColor(if (item.isError) palette.errorText else palette.textOnCard)
                    tv.setTextIsSelectable(false)
                }
                attachLongPress(card, item, holder)
                val visionSwitch = holder.itemView.findViewById<Button>(R.id.agentVisionSwitch)
                if (item.visionOfferKey.isNotBlank()) {
                    visionSwitch.visibility = View.VISIBLE
                    visionSwitch.text = "Switch to ${item.visionOfferLabel.ifBlank { "a vision model" }}"
                    Ui.primaryButton(visionSwitch, palette, density, 12f)
                    visionSwitch.setOnClickListener { onVisionSwitch?.invoke(item.visionOfferKey) }
                } else {
                    visionSwitch.visibility = View.GONE
                    visionSwitch.setOnClickListener(null)
                }
                val machineView = holder.itemView.findViewById<TextView>(R.id.agentMachine)
                if (item.machineLine.isNotBlank()) {
                    machineView.visibility = View.VISIBLE
                    machineView.text = item.machineLine
                    machineView.setTextColor(palette.textSecondary)
                } else {
                    machineView.visibility = View.GONE
                }
                val retryRow = holder.itemView.findViewById<LinearLayout>(R.id.agentRetryRow)
                val retryNote = holder.itemView.findViewById<TextView>(R.id.agentMachineNote)
                val ordinaryTry = holder.itemView.findViewById<Button>(R.id.agentTryAgain)
                if ((item.machineLost || item.retryOffers) && item.retryRunId > 0L) {
                    retryRow.visibility = View.VISIBLE
                    ordinaryTry.visibility = View.GONE
                    val here = holder.itemView.findViewById<Button>(R.id.agentRetryHere)
                    val there = holder.itemView.findViewById<Button>(R.id.agentRetryThere)
                    here.text = MachineRules.RETRY_HERE
                    there.text = MachineRules.RETRY_THERE
                    Ui.quietButton(here, palette, density, 12f)
                    here.setTextColor(palette.accentTop)
                    here.isEnabled = true
                    here.alpha = 1f
                    here.setOnClickListener { onMachineRetry?.invoke(item.retryRunId, true) }
                    Ui.quietButton(there, palette, density, 12f)
                    there.isEnabled = item.retryThereEnabled
                    there.alpha = if (item.retryThereEnabled) 1f else 0.45f
                    there.setTextColor(palette.accentTop)
                    there.setOnClickListener { if (item.retryThereEnabled) onMachineRetry?.invoke(item.retryRunId, false) }
                    if (item.machineNote.isNotBlank()) {
                        retryNote.visibility = View.VISIBLE
                        retryNote.text = item.machineNote
                        retryNote.setTextColor(palette.textSecondary)
                    } else retryNote.visibility = View.GONE
                } else {
                    retryRow.visibility = View.GONE
                    retryNote.visibility = View.GONE
                }
                val tryAgain = ordinaryTry
                tryAgain.visibility = if (item.tryAgain && !((item.machineLost || item.retryOffers) && item.retryRunId > 0L)) View.VISIBLE else View.GONE
                if (tryAgain.visibility == View.VISIBLE) {
                    tryAgain.text = if (item.retryRunId > 0L) RunQueueRules.RETRY_LABEL else "Try again"
                    Ui.quietButton(tryAgain, palette, density, 12f)
                    tryAgain.setTextColor(palette.accentTop)
                    tryAgain.setOnClickListener { onRetryItem?.invoke(position) }
                }
                val offerRow = holder.itemView.findViewById<LinearLayout>(R.id.agentOfferRow)
                val show = BubbleRules.shouldOfferSkill(items, position, !palette.showIncognitoBadge)
                offerRow.visibility = if (show) View.VISIBLE else View.GONE
                if (show) {
                    val offerText = holder.itemView.findViewById<TextView>(R.id.agentOfferText)
                    offerText.text = "Save this as a skill?"
                    offerText.setTextColor(palette.successText)
                    offerText.setOnClickListener {
                        BubbleRules.skillDraft(items, position)?.let { onOfferSkillSave?.invoke(position, it) }
                    }
                    val save = holder.itemView.findViewById<Button>(R.id.agentOfferSave)
                    save.text = "Save"
                    Ui.quietButton(save, palette, density, 10f)
                    save.setTextColor(palette.successText)
                    save.setOnClickListener {
                        BubbleRules.skillDraft(items, position)?.let { onOfferSkillSave?.invoke(position, it) }
                    }
                    val no = holder.itemView.findViewById<Button>(R.id.agentOfferNo)
                    no.text = "No"
                    Ui.quietButton(no, palette, density, 10f)
                    no.setTextColor(palette.textSecondary)
                    no.setOnClickListener { onOfferSkillDismiss?.invoke(position) }
                }
            }
            is UiItem.Step -> {
                val row = holder.itemView
                val icon = row.findViewById<ImageView>(R.id.stepIcon)
                val tv = row.findViewById<TextView>(R.id.stepText)
                val working = row.findViewById<TextView>(R.id.stepWorking)
                val thinking = row.findViewById<TextView>(R.id.stepThinking)
                val result = row.findViewById<TextView>(R.id.stepResult)
                val resultRow = row.findViewById<LinearLayout>(R.id.stepResultRow)
                val toggle = row.findViewById<TextView>(R.id.stepDetailToggle)
                val detail = row.findViewById<TextView>(R.id.stepDetail)
                val rawToggle = row.findViewById<TextView>(R.id.stepResultRawToggle)
                val rawView = row.findViewById<TextView>(R.id.stepResultRaw)
                val noteText = item.note.trim()
                val cancelBtn = row.findViewById<Button?>(R.id.stepCancel)
                if (cancelBtn != null) {
                    if (item.cancelHandoffId.isNotBlank()) {
                        cancelBtn.visibility = View.VISIBLE
                        cancelBtn.text = "Cancel"
                        Ui.quietButton(cancelBtn, palette, density, 11f)
                        cancelBtn.setTextColor(palette.errorText)
                        cancelBtn.setOnClickListener { onHandoffCancel?.invoke(item.cancelHandoffId) }
                    } else {
                        cancelBtn.visibility = View.GONE
                        cancelBtn.setOnClickListener(null)
                    }
                }
                // Piece 57: a bot note is the only default text. No tool name, result line or JSON is shown.
                row.visibility = if (noteText.isBlank() && item.cancelHandoffId.isBlank()) View.GONE else View.VISIBLE
                tv.text = noteText
                tv.setTextColor(if (item.state == StepState.FAILED) palette.errorText else palette.textSecondary)
                tv.visibility = if (noteText.isBlank()) View.GONE else View.VISIBLE
                when (item.state) {
                    StepState.RUNNING -> {
                        icon.setImageResource(R.drawable.ic_chevron_right)
                        tint(icon, palette.textSecondary)
                    }
                    StepState.DONE -> {
                        icon.setImageResource(R.drawable.ic_check)
                        tint(icon, palette.successText)
                    }
                    StepState.FAILED -> {
                        icon.setImageResource(R.drawable.ic_close)
                        tint(icon, palette.errorText)
                    }
                }
                working.setTextColor(palette.textSecondary)
                working.visibility = if (item.state == StepState.RUNNING && noteText.isNotBlank()) View.VISIBLE else View.GONE
                thinking.visibility = View.GONE
                result.visibility = View.GONE
                resultRow.visibility = View.GONE
                rawToggle.visibility = View.GONE
                rawView.visibility = View.GONE
                val rawText = item.raw.trim()
                toggle.setTextColor(palette.textSecondary)
                toggle.visibility = if (rawText.isBlank()) View.GONE else View.VISIBLE
                detail.text = ""
                detail.setTextColor(palette.textSecondary)
                detail.visibility = View.GONE
                toggle.text = "..."
                toggle.contentDescription = "show raw call"
                toggle.setOnClickListener {
                    val open = detail.visibility == View.VISIBLE
                    detail.text = if (open) "" else rawText
                    detail.visibility = if (open) View.GONE else View.VISIBLE
                }
            }
            is UiItem.Ask -> {
                val card = holder.itemView.findViewById<LinearLayout>(R.id.card)
                card.background = Ui.cardBackground(density, palette.cardTop, palette.cardBottom, palette.cardStroke, 18f)
                Ui.elevate(card, density, 1f, null)
                val question = holder.itemView.findViewById<TextView>(R.id.askQuestion)
                question.text = item.question
                question.setTextColor(palette.textOnCard)
                val input = holder.itemView.findViewById<EditText>(R.id.askInput)
                val button = holder.itemView.findViewById<Button>(R.id.askButton)
                val answer = holder.itemView.findViewById<TextView>(R.id.askAnswer)
                input.background = Ui.gradient(density, palette.inputFill, palette.inputFill, palette.inputStroke, 1f, 12f)
                input.setTextColor(palette.inputText)
                input.setHintTextColor(palette.inputHint)
                Ui.primaryButton(button, palette, density, 12f)
                if (item.answer != null) {
                    input.visibility = View.GONE
                    button.visibility = View.GONE
                    answer.visibility = View.VISIBLE
                    answer.text = "Answered: ${item.answer}"
                    answer.setTextColor(palette.textOnCard)
                } else {
                    input.visibility = View.VISIBLE
                    button.visibility = View.VISIBLE
                    answer.visibility = View.GONE
                    input.setText("")
                    button.setOnClickListener {
                        val text = input.text.toString().trim()
                        if (text.isNotEmpty()) onAskAnswer?.invoke(item.id, text)
                    }
                }
            }
            is UiItem.PhoneSetup -> {
                val card = holder.itemView.findViewById<LinearLayout>(R.id.card)
                card.background = Ui.cardBackground(density, palette.cardTop, palette.cardBottom, palette.cardStroke, 18f)
                Ui.elevate(card, density, 1f, null)
                val tv = holder.itemView.findViewById<TextView>(R.id.phoneSetupText)
                tv.text = item.text
                tv.setTextColor(palette.textOnCard)
                val button = holder.itemView.findViewById<Button>(R.id.phoneSetupButton)
                Ui.primaryButton(button, palette, density, 12f)
                button.setOnClickListener { onOpenPhoneSettings?.invoke() }
            }
            is UiItem.VideoCard -> {
                val card = holder.itemView.findViewById<LinearLayout>(R.id.videoCard)
                card.background = Ui.cardBackground(density, palette.cardTop, palette.cardBottom, palette.cardStroke, 18f)
                Ui.elevate(card, density, 1f, null)
                val o = runCatching { org.json.JSONObject(item.cardJson) }.getOrDefault(org.json.JSONObject())
                val status = o.optString("status", "")
                holder.itemView.findViewById<TextView>(R.id.videoStatus).apply { text = o.optString("statusLabel", status); setTextColor(palette.textSecondary) }
                holder.itemView.findViewById<TextView>(R.id.videoPrompt).apply { text = o.optString("prompt", "Video clip"); setTextColor(palette.textOnCard) }
                val metaBits = listOf(o.optString("lengthLine", o.optInt("seconds", 0).toString() + " seconds"), o.optString("size"), o.optString("providerLabel")).filter { it.isNotBlank() }
                holder.itemView.findViewById<TextView>(R.id.videoMeta).apply { text = metaBits.joinToString(" · "); setTextColor(palette.textSecondary) }
                holder.itemView.findViewById<TextView>(R.id.videoPlan).apply { text = listOf(o.optString("maxLine"), o.optString("costLine")).filter { it.isNotBlank() }.joinToString(" · "); setTextColor(palette.textSecondary) }
                holder.itemView.findViewById<TextView>(R.id.videoVoice).apply {
                    text = o.optString("voiceLine", o.optString("line"))
                    setTextColor(if (status == "failed" || status == "blocked" || status == "abliterated") palette.errorText else if (status == "done") palette.successText else palette.textOnCard)
                }
                val video = holder.itemView.findViewById<android.widget.VideoView>(R.id.videoPlayer)
                val file = if (status == "done" && o.optBoolean("saved", false)) o.optString("file").takeIf { it.isNotBlank() } else null
                if (file != null) {
                    val f = imageLoader?.invoke(file)
                    if (f != null && f.exists()) {
                        video.visibility = View.VISIBLE
                        try {
                            val uri = androidx.core.content.FileProvider.getUriForFile(holder.itemView.context, holder.itemView.context.packageName + ".files", f)
                            video.setVideoURI(uri)
                            video.setMediaController(android.widget.MediaController(holder.itemView.context).also { it.setAnchorView(video) })
                        } catch (e: Exception) { video.visibility = View.GONE }
                    } else video.visibility = View.GONE
                } else video.visibility = View.GONE
                val openSettings = holder.itemView.findViewById<Button>(R.id.videoOpenSettings)
                val save = holder.itemView.findViewById<Button>(R.id.videoSave)
                val share = holder.itemView.findViewById<Button>(R.id.videoShare)
                val open = holder.itemView.findViewById<Button>(R.id.videoOpen)
                val missing = o.optBoolean("missingProvider", false)
                openSettings.visibility = if (missing) View.VISIBLE else View.GONE
                if (missing) { openSettings.text = "Open Video Settings"; Ui.primaryButton(openSettings, palette, density, 12f); openSettings.setOnClickListener { onOpenVideoSettings?.invoke() } }
                val done = status == "done"
                save.visibility = if (done) View.VISIBLE else View.GONE
                share.visibility = if (done) View.VISIBLE else View.GONE
                open.visibility = if (done) View.VISIBLE else View.GONE
                if (done) {
                    Ui.quietButton(save, palette, density, 11f); Ui.quietButton(share, palette, density, 11f); Ui.quietButton(open, palette, density, 11f)
                    save.setOnClickListener { onVideoSave?.invoke(item.jobId.toString()) }
                    share.setOnClickListener { onVideoShare?.invoke(o.optString("file")) }
                    open.setOnClickListener { onVideoOpen?.invoke(o.optString("file")) }
                }
            }
            is UiItem.FileOffer -> {
                val card = holder.itemView.findViewById<LinearLayout>(R.id.fileOfferCard)
                card.background = Ui.cardBackground(density, palette.cardTop, palette.cardBottom, palette.cardStroke, 18f)
                Ui.elevate(card, density, 1f, null)
                val tv = holder.itemView.findViewById<TextView>(R.id.fileOfferText)
                val image = holder.itemView.findViewById<ImageView>(R.id.fileOfferImage)
                val open = holder.itemView.findViewById<Button>(R.id.fileOfferOpen)
                val share = holder.itemView.findViewById<Button>(R.id.fileOfferShare)
                val imageFile = if (isImageName(item.name)) imageLoader?.invoke(item.name) else null
                if (imageFile != null && imageFile.isFile) {
                    val opts = BitmapFactory.Options().apply { inSampleSize = 2 }
                    val bmp = runCatching { BitmapFactory.decodeFile(imageFile.absolutePath, opts) }.getOrNull()
                    if (bmp != null) {
                        val screenH = holder.itemView.resources.displayMetrics.heightPixels
                        val maxH = (screenH * 0.52f).toInt().coerceAtMost((430 * density).toInt())
                        val lp = image.layoutParams
                        lp.height = ViewGroup.LayoutParams.WRAP_CONTENT
                        lp.width = ViewGroup.LayoutParams.MATCH_PARENT
                        image.layoutParams = lp
                        image.maxHeight = maxH
                        image.minimumHeight = (120 * density).toInt()
                        image.adjustViewBounds = true
                        image.scaleType = ImageView.ScaleType.FIT_CENTER
                        image.setImageBitmap(bmp)
                        image.visibility = View.VISIBLE
                        image.clipToOutline = true
                        image.outlineProvider = android.view.ViewOutlineProvider.BACKGROUND
                        image.background = Ui.rounded(density, palette.stepFill, palette.cardStroke, 1f, 16f)
                        image.setOnClickListener { onOpenFile?.invoke(item.name) }
                    } else {
                        image.visibility = View.GONE
                    }
                } else {
                    image.setImageDrawable(null)
                    image.visibility = View.GONE
                }
                val preview = previewLoader?.invoke(item.name)
                val kind = preview?.kind ?: MediaRules.kindLabel(item.name)
                tv.text = if (imageFile != null) "Picture ready: ${item.name}" else "File ready: ${item.name}"
                tv.setTextColor(palette.textOnCard)
                val meta = holder.itemView.findViewById<TextView>(R.id.fileOfferMeta)
                val previewText = holder.itemView.findViewById<TextView>(R.id.fileOfferPreview)
                meta.text = if (preview != null) "$kind \u00B7 ${preview.size}" else kind
                meta.setTextColor(palette.textSecondary)
                if (preview != null && preview.preview.isNotBlank()) {
                    previewText.text = preview.preview
                    previewText.setTextColor(palette.textSecondary)
                    previewText.visibility = View.VISIBLE
                } else {
                    previewText.visibility = View.GONE
                }
                open.text = "View"
                Ui.primaryButton(open, palette, density, 12f)
                Ui.quietButton(share, palette, density, 12f)
                val openIt = { onOpenFile?.invoke(item.name) }
                card.setOnClickListener { openIt() }
                open.setOnClickListener { openIt() }
                share.setOnClickListener { onShareFile?.invoke(item.name) }
                val sheetRow = holder.itemView.findViewById<LinearLayout>(R.id.fileOfferSheetRow)
                val extract = holder.itemView.findViewById<Button>(R.id.fileOfferExtract)
                val summarize = holder.itemView.findViewById<Button>(R.id.fileOfferSummarize)
                val isSheet = SheetReader.isSheetName(item.name) || item.name.substringAfterLast('.', "").lowercase() == "xlsx"
                if (isSheet) {
                    sheetRow.visibility = View.VISIBLE
                    Ui.quietButton(extract, palette, density, 12f)
                    Ui.quietButton(summarize, palette, density, 12f)
                    extract.setOnClickListener { onSheetAction?.invoke("extract", item.name) }
                    summarize.setOnClickListener { onSheetAction?.invoke("summarize", item.name) }
                } else {
                    sheetRow.visibility = View.GONE
                }
            }
            is UiItem.Welcome -> {
                val card = holder.itemView.findViewById<LinearLayout>(R.id.welcomeCard)
                card.background = Ui.cardBackground(density, palette.cardTop, palette.cardBottom, palette.cardStroke, 18f)
                Ui.elevate(card, density, 1f, null)
                val icon = holder.itemView.findViewById<ImageView>(R.id.welcomeIcon)
                icon.setImageResource(R.drawable.ic_rook_line)
                icon.setPaddingRelative((8 * density).toInt(), (8 * density).toInt(), (8 * density).toInt(), (8 * density).toInt())
                icon.background = Ui.rounded(density, palette.badgeFill, palette.cardStroke, 1f, 12f)
                tint(icon, palette.accentTop)
                val title = holder.itemView.findViewById<TextView>(R.id.welcomeTitle)
                title.setTextColor(palette.textOnCard)
                val body = holder.itemView.findViewById<TextView>(R.id.welcomeText)
                body.text = item.text
                body.setTextColor(palette.textSecondary)
                val tips = listOf(
                    R.id.welcomeP1 to "Open example.com and tell me its title",
                    R.id.welcomeP2 to "Make a one-page PDF about chess openings",
                    R.id.welcomeP3 to "Draw a picture of a rook on a dark blue board"
                )
                for ((id, text) in tips) {
                    val b = holder.itemView.findViewById<Button>(id)
                    b.text = text
                    Ui.quietButton(b, palette, density, 12f)
                    b.setOnClickListener { onSuggestion?.invoke(text) }
                }
            }
            is UiItem.Suggestion -> {
                val card = holder.itemView.findViewById<LinearLayout>(R.id.suggestionCard)
                card.background = Ui.cardBackground(density, palette.cardTop, palette.cardBottom, palette.cardStroke, 18f)
                Ui.elevate(card, density, 1f, null)
                val tv = holder.itemView.findViewById<TextView>(R.id.suggestionText)
                tv.text = item.text
                tv.setTextColor(palette.textOnCard)
                val add = holder.itemView.findViewById<Button>(R.id.suggestionAdd)
                add.text = "Add"
                add.stateListAnimator = null
                Ui.primaryButton(add, palette, density, 12f)
                add.setOnClickListener { onSuggestionAdd?.invoke(item.id) }
                val dis = holder.itemView.findViewById<Button>(R.id.suggestionDismiss)
                dis.text = "Dismiss"
                dis.stateListAnimator = null
                Ui.quietButton(dis, palette, density, 12f)
                dis.setOnClickListener { onSuggestionDismiss?.invoke(item.id) }
            }
            is UiItem.Approval -> {
                val card = holder.itemView.findViewById<LinearLayout>(R.id.approvalCard)
                card.background = Ui.cardBackground(density, palette.cardTop, palette.cardBottom, palette.cardStroke, 18f)
                Ui.elevate(card, density, 1f, null)
                val heading = holder.itemView.findViewById<TextView>(R.id.approvalHeading)
                heading.text = item.waitingText.ifBlank { "Approval needed" }
                heading.setTextColor(palette.accentTop)
                val what = holder.itemView.findViewById<TextView>(R.id.approvalWhat)
                what.text = item.action
                what.setTextColor(palette.textOnCard)
                val target = holder.itemView.findViewById<TextView>(R.id.approvalTarget)
                target.text = if (item.target.isBlank()) "" else "Where: " + item.target
                target.setTextColor(palette.textSecondary)
                target.visibility = if (item.target.isBlank()) View.GONE else View.VISIBLE
                val detail = holder.itemView.findViewById<TextView>(R.id.approvalDetail)
                detail.text = item.detail
                detail.setTextColor(palette.textOnCard)
                detail.visibility = if (item.detail.isBlank()) View.GONE else View.VISIBLE
                val row = holder.itemView.findViewById<LinearLayout>(R.id.approvalButtons)
                val approve = holder.itemView.findViewById<Button>(R.id.approvalApprove)
                val deny = holder.itemView.findViewById<Button>(R.id.approvalDeny)
                val always = holder.itemView.findViewById<Button>(R.id.approvalAlways)
                val alwaysLine = holder.itemView.findViewById<TextView>(R.id.approvalAlwaysLine)
                val status = holder.itemView.findViewById<TextView>(R.id.approvalStatus)
                approve.text = "Approve"
                approve.stateListAnimator = null
                Ui.primaryButton(approve, palette, density, 13f)
                deny.text = "Deny"
                deny.stateListAnimator = null
                Ui.quietButton(deny, palette, density, 13f)
                always.text = AlwaysAllowRules.BUTTON
                always.stateListAnimator = null
                Ui.quietButton(always, palette, density, 12f)
                if (item.status == "waiting") {
                    row.visibility = View.VISIBLE
                    status.visibility = View.GONE
                    approve.isEnabled = true
                    deny.isEnabled = true
                    approve.setOnClickListener { onApprovalDecide?.invoke(item.id, true) }
                    deny.setOnClickListener { onApprovalDecide?.invoke(item.id, false) }
                    val canAlways = item.alwaysLine.isNotBlank() && !palette.showIncognitoBadge
                    alwaysLine.visibility = if (canAlways) View.VISIBLE else View.GONE
                    alwaysLine.text = item.alwaysLine
                    alwaysLine.setTextColor(palette.textSecondary)
                    always.visibility = if (canAlways) View.VISIBLE else View.GONE
                    always.isEnabled = canAlways
                    always.setOnClickListener { if (canAlways) onApprovalAlways?.invoke(item.id) }
                } else {
                    row.visibility = View.GONE
                    alwaysLine.visibility = View.GONE
                    always.visibility = View.GONE
                    status.visibility = View.VISIBLE
                    status.text = when (item.status) {
                        "approved" -> "Approved"
                        "snoozed" -> "Snoozed. In Approvals until it returns."
                        "dismissed" -> "Dismissed. Cancelled."
                        else -> "Denied. Cancelled."
                    }
                    status.setTextColor(when (item.status) {
                        "approved" -> palette.successText
                        "snoozed" -> palette.textSecondary
                        else -> palette.errorText
                    })
                }
            }
            is UiItem.Browser -> bindBrowser(holder, item, true)
            is UiItem.Handoff -> {
                val card = holder.itemView.findViewById<LinearLayout>(R.id.handoffCard)
                card.background = Ui.cardBackground(density, palette.stepFill, palette.stepFill, palette.stepStroke, 18f)
                val tv = holder.itemView.findViewById<TextView>(R.id.handoffText)
                tv.text = DelegationRules.handoffLine(item.targetName, item.task, item.status)
                tv.setTextColor(
                    when (item.status) {
                        "failed", "timeout" -> palette.errorText
                        "done" -> palette.successText
                        else -> palette.textSecondary
                    }
                )
                card.setOnClickListener { onOpenHandoff?.invoke(item.targetBotId) }
                card.contentDescription = "Hand-off to ${item.targetName}. Tap to open its chat."
            }
            is UiItem.ClockCard -> {
                val card = holder.itemView.findViewById<LinearLayout>(R.id.clockCardBox)
                card.background = Ui.cardBackground(density, palette.cardTop, palette.cardBottom, palette.cardStroke, 18f)
                Ui.elevate(card, density, 1f, null)
                val title = holder.itemView.findViewById<TextView>(R.id.clockCardTitle)
                title.text = "Clock app"
                title.setTextColor(palette.accentTop)
                val tv = holder.itemView.findViewById<TextView>(R.id.clockCardText)
                tv.text = item.text
                tv.setTextColor(palette.textOnCard)
            }
            is UiItem.Day -> {
                val tv = holder.itemView as TextView
                tv.text = item.label.uppercase()
                tv.setTextColor(palette.textSecondary)
            }
            is UiItem.Draft -> bindDraft(holder, item.card)
            UiItem.Typing -> {
                val card = holder.itemView.findViewById<LinearLayout>(R.id.typingCard)
                card.background = Ui.cardBackground(density, palette.cardTop, palette.cardBottom, palette.cardStroke, 18f)
                Ui.elevate(card, density, 1f, null)
                val dots = holder.itemView.findViewById<TypingDotsView>(R.id.typingDots)
                dots.setDotColor(palette.textSecondary)
                val tv = holder.itemView.findViewById<TextView>(R.id.typingText)
                tv.text = if (palette.showIncognitoBadge) "Abliterated is thinking" else "Rook is thinking"
                tv.setTextColor(palette.textSecondary)
            }
        }
    }

    private fun draftBg(fill: Int, stroke: Int, density: Float, radius: Float = 12f): GradientDrawable =
        GradientDrawable().apply {
            shape = GradientDrawable.RECTANGLE
            cornerRadius = radius * density
            setColor(fill)
            setStroke((1.5f * density).toInt().coerceAtLeast(1), stroke)
        }

    private fun styleDraftButton(b: Button, density: Float, primary: Boolean, enabled: Boolean = true) {
        b.stateListAnimator = null
        b.isAllCaps = false
        b.setTextColor(if (primary) 0xFFFFF7E6.toInt() else 0xFF1F2A44.toInt())
        b.background = draftBg(if (primary) 0xFF1F2A44.toInt() else 0xFFFFF7E6.toInt(), 0xFF1F2A44.toInt(), density, 10f)
        b.alpha = if (enabled) 1f else 0.45f
        b.isEnabled = enabled
    }

    /** Piece 81: cream card with navy outline. It never displays raw detail; Step raw stays the only raw place. */
    private fun bindDraft(holder: RecyclerView.ViewHolder, card: DraftCard) {
        val density = holder.itemView.resources.displayMetrics.density
        val root = holder.itemView.findViewById<LinearLayout>(R.id.draftCard)
        val navy = 0xFF1F2A44.toInt()
        val cream = 0xFFFFF7E6.toInt()
        val discarded = card.status == DraftCards.STATUS_DISCARDED
        val plainReceipt = card.status == DraftCards.STATUS_SENT || card.status == DraftCards.STATUS_SAVED
        val textColor = if (discarded) 0xFF5A5A5A.toInt() else navy
        root.background = if (plainReceipt) null else draftBg(if (discarded) 0xFFE5E5E5.toInt() else cream, if (discarded) 0xFF8A8A8A.toInt() else navy, density, 16f)
        val kind = holder.itemView.findViewById<TextView>(R.id.draftKind)
        val target = holder.itemView.findViewById<TextView>(R.id.draftTarget)
        val subject = holder.itemView.findViewById<TextView>(R.id.draftSubject)
        val body = holder.itemView.findViewById<TextView>(R.id.draftBody)
        val edit = holder.itemView.findViewById<EditText>(R.id.draftEdit)
        val secretInput = holder.itemView.findViewById<EditText>(R.id.draftSecretInput)
        val actions = holder.itemView.findViewById<LinearLayout>(R.id.draftActions)
        val editBtn = holder.itemView.findViewById<Button>(R.id.draftEditBtn)
        val sendBtn = holder.itemView.findViewById<Button>(R.id.draftSendBtn)
        val discardBtn = holder.itemView.findViewById<Button>(R.id.draftDiscardBtn)
        val secretSave = holder.itemView.findViewById<Button>(R.id.draftSecretSaveBtn)
        val retryBtn = holder.itemView.findViewById<Button>(R.id.draftRetryBtn)
        val receipt = holder.itemView.findViewById<TextView>(R.id.draftReceipt)
        kind.setTextColor(textColor)
        target.setTextColor(textColor)
        subject.setTextColor(textColor)
        body.setTextColor(textColor)
        // Sent and saved cards sit directly on the dark chat background, so their receipt line uses cream.
        receipt.setTextColor(if (plainReceipt) 0xFFFFF7E6.toInt() else textColor)
        kind.text = DraftCards.kindLabel(card.kind)
        kind.visibility = if (plainReceipt) View.GONE else View.VISIBLE
        target.text = card.target
        target.visibility = if (card.target.isBlank()) View.GONE else View.VISIBLE
        subject.text = card.subject
        subject.visibility = if (card.subject.isBlank()) View.GONE else View.VISIBLE
        body.text = card.body
        body.background = draftBg(0xFFFFFFFF.toInt(), navy, density, 10f)
        body.setPadding((10 * density).toInt(), (10 * density).toInt(), (10 * density).toInt(), (10 * density).toInt())
        body.visibility = View.VISIBLE
        edit.background = draftBg(0xFFFFFFFF.toInt(), navy, density, 10f)
        edit.setTextColor(navy)
        edit.setHintTextColor(0x991F2A44.toInt())
        secretInput.background = draftBg(0xFFFFFFFF.toInt(), navy, density, 10f)
        secretInput.setTextColor(navy)
        secretInput.setHintTextColor(0x991F2A44.toInt())
        secretSave.text = "Save"
        styleDraftButton(secretSave, density, true)
        actions.visibility = View.VISIBLE
        editBtn.text = "Edit"
        styleDraftButton(editBtn, density, false)
        styleDraftButton(sendBtn, density, true)
        styleDraftButton(discardBtn, density, false)
        styleDraftButton(retryBtn, density, true)
        sendBtn.text = "Send"
        discardBtn.text = "Discard"
        retryBtn.text = "Retry"
        edit.visibility = View.GONE
        secretInput.visibility = View.GONE
        secretSave.visibility = View.GONE
        retryBtn.visibility = View.GONE
        receipt.visibility = View.GONE
        editBtn.visibility = View.VISIBLE
        sendBtn.visibility = View.VISIBLE
        discardBtn.visibility = View.VISIBLE
        when (card.status) {
            DraftCards.STATUS_SENT, DraftCards.STATUS_SAVED -> {
                actions.visibility = View.GONE
                body.visibility = View.GONE
                target.visibility = View.GONE
                subject.visibility = View.GONE
                receipt.visibility = View.VISIBLE
                receipt.text = card.receipt
            }
            DraftCards.STATUS_DISCARDED -> {
                actions.visibility = View.GONE
                receipt.visibility = View.VISIBLE
                receipt.text = card.receipt.ifBlank { DraftCards.DISCARD_LINE }
            }
            else -> {
                if (card.kind == DraftCards.KIND_SECRET) {
                    editBtn.visibility = View.GONE
                    sendBtn.visibility = View.GONE
                    if (card.status == DraftCards.STATUS_ERROR) {
                        receipt.visibility = View.VISIBLE
                        receipt.text = card.receipt
                    }
                    secretInput.setText("")
                    secretInput.visibility = View.VISIBLE
                    secretSave.visibility = View.VISIBLE
                    actions.visibility = View.VISIBLE
                    discardBtn.visibility = View.VISIBLE
                    secretSave.setOnClickListener {
                        val value = secretInput.text.toString()
                        secretInput.setText("")
                        onDraftSecret?.invoke(card.id, value)
                    }
                    discardBtn.setOnClickListener { onDraftDiscard?.invoke(card.id) }
                } else if (editingDraftId == card.id) {
                    body.visibility = View.GONE
                    edit.visibility = View.VISIBLE
                    edit.setText(card.body)
                    edit.setSelection(edit.text.length)
                    editBtn.text = "Save"
                    editBtn.visibility = View.VISIBLE
                    sendBtn.visibility = View.GONE
                    discardBtn.text = "Cancel"
                    discardBtn.visibility = View.VISIBLE
                    editBtn.setOnClickListener {
                        val text = edit.text.toString()
                        editingDraftId = null
                        onDraftEdit?.invoke(card.id, text)
                        notifyItemChanged(holder.bindingAdapterPosition)
                    }
                    discardBtn.setOnClickListener {
                        editingDraftId = null
                        notifyItemChanged(holder.bindingAdapterPosition)
                    }
                } else {
                    if (card.status == DraftCards.STATUS_ERROR) {
                        receipt.visibility = View.VISIBLE
                        receipt.text = card.receipt
                        retryBtn.visibility = View.VISIBLE
                        retryBtn.setOnClickListener { onDraftSend?.invoke(card.id) }
                    }
                    editBtn.setOnClickListener {
                        editingDraftId = card.id
                        notifyItemChanged(holder.bindingAdapterPosition)
                    }
                    sendBtn.setOnClickListener { onDraftSend?.invoke(card.id) }
                    discardBtn.setOnClickListener { onDraftDiscard?.invoke(card.id) }
                }
            }
        }
    }

}
