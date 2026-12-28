package com.corbin.pocketagent

/** What kind of shared or picked file came in. */
enum class AttachmentKind { IMAGE, PDF, TEXT, DOC, AUDIO, VIDEO, OTHER }

data class AttachmentPack(
    val attachments: List<Attachment> = emptyList(),
    val kind: AttachmentKind = AttachmentKind.OTHER,
    val prompt: String = "",
    val error: String? = null,
    val note: String? = null,
    val resizeNote: String? = null
)

/** Pure rules for shared files, picked files and images. Same words as the desktop app. */
object AttachmentRules {
    const val MAX_IMAGE_BYTES = 20L * 1024L * 1024L
    const val MAX_DOC_BYTES = 12L * 1024L * 1024L
    const val MAX_OTHER_BYTES = 25L * 1024L * 1024L
    const val MAX_IMAGE_SIDE = 1280
    const val MAX_PDF_PAGES = 3
    const val MAX_TEXT_BYTES = 60_000
    const val MAX_TEXT_CHARS = 8000

    const val VISION_LINE = "this bot's model can't look at pictures."

    private val IMAGE_EXT = setOf("png", "jpg", "jpeg", "webp", "gif", "bmp", "heic", "heif")
    private val AUDIO_EXT = setOf("mp3", "wav", "m4a", "aac", "ogg", "opus", "flac", "amr", "3gp")
    private val VIDEO_EXT = setOf("mp4", "mkv", "mov", "avi", "webm", "3g2", "m4v")
    private val TEXT_EXT = setOf("txt", "md", "markdown", "csv", "tsv", "log", "json", "yaml", "yml", "html", "htm")
    private val DOC_EXT = setOf("docx", "pdf")

    fun kind(mime: String, name: String): AttachmentKind {
        val m = mime.lowercase().substringBefore(';').trim()
        val ext = name.substringAfterLast('.', "").lowercase()
        return when {
            m.startsWith("image/") || ext in IMAGE_EXT -> AttachmentKind.IMAGE
            m == "application/pdf" || ext == "pdf" -> AttachmentKind.PDF
            m.startsWith("audio/") || ext in AUDIO_EXT -> AttachmentKind.AUDIO
            m.startsWith("video/") || ext in VIDEO_EXT -> AttachmentKind.VIDEO
            m == "application/vnd.openxmlformats-officedocument.wordprocessingml.document" || ext == "docx" -> AttachmentKind.DOC
            m.startsWith("text/") || ext in TEXT_EXT -> AttachmentKind.TEXT
            else -> AttachmentKind.OTHER
        }
    }

    /** Shrinks a width/height pair so the longest side is at most [maxSide]. */
    fun fit(width: Int, height: Int, maxSide: Int = MAX_IMAGE_SIDE): Pair<Int, Int> {
        if (width <= 0 || height <= 0) return 1 to 1
        if (width <= maxSide && height <= maxSide) return width to height
        val ratio = maxSide.toFloat() / maxOf(width, height)
        return (width * ratio).toInt().coerceAtLeast(1) to (height * ratio).toInt().coerceAtLeast(1)
    }

    /** In-sample size for big decoded photos before the final scale. */
    fun sampleSize(width: Int, height: Int, maxSide: Int = MAX_IMAGE_SIDE * 2): Int {
        var sample = 1
        while (maxOf(width, height) / sample > maxSide) sample *= 2
        return sample
    }

    fun defaultPrompt(kind: AttachmentKind): String = when (kind) {
        AttachmentKind.IMAGE -> "Tell me what is in this image."
        AttachmentKind.PDF -> "Read this PDF and tell me what it says."
        AttachmentKind.TEXT, AttachmentKind.DOC -> "Read this file and tell me what it says."
        else -> ""
    }

    fun limitsLine(): String = "Phone limit: pictures up to 20 MB, PDFs and documents up to 12 MB, other files up to 25 MB."

    fun tooLargeMessage(): String = "That image is too large for me to read (it is over 20 MB). Pick a smaller image."

    /** Null when the file is under the phone limit, otherwise one plain refusal line. */
    fun tooLargeFor(kind: AttachmentKind, bytes: Long): String? {
        return when {
            kind == AttachmentKind.IMAGE && bytes > MAX_IMAGE_BYTES -> tooLargeMessage()
            (kind == AttachmentKind.PDF || kind == AttachmentKind.DOC || kind == AttachmentKind.TEXT) && bytes > MAX_DOC_BYTES ->
                "That file is too large for me to read (it is over 12 MB). Pick a smaller file."
            (kind == AttachmentKind.AUDIO || kind == AttachmentKind.VIDEO || kind == AttachmentKind.OTHER) && bytes > MAX_OTHER_BYTES ->
                "That file is too large for me to send (it is over 25 MB). Pick a smaller file."
            else -> null
        }
    }

    fun audioLine(): String =
        "i can't hear voice notes yet. a saved key for a transcription provider would let me transcribe audio. i saved the file in this bot's Library so you can open it or share it later."

    fun videoLine(): String =
        "i can't hear video yet. a saved key for a transcription provider would transcribe the audio. i saved the file in this bot's Library so you can open it or share it later."

    fun otherLine(): String =
        "i can't read that file type yet. i saved it in this bot's Library so you can open it later."

    fun visionUnsupportedLine(): String = VISION_LINE

    fun visionOfferLine(label: String): String = "switch to $label to read pictures."

    fun resizeNote(fromW: Int, fromH: Int, toW: Int, toH: Int): String =
        "resized picture from ${fromW}x$fromH to ${toW}x$toH before upload"

    /** Tool used to gate an attachment through the Piece 46 permission gate. */
    fun attachmentTool(kind: AttachmentKind, needsVision: Boolean = false): String = when (kind) {
        AttachmentKind.IMAGE -> "read_image"
        AttachmentKind.PDF -> if (needsVision) "read_image" else "extract_text"
        AttachmentKind.TEXT, AttachmentKind.DOC -> "extract_text"
        else -> "attach_files"
    }

    /** Null when the bot may hand this file to a model, otherwise the same plain block line as desktop. */
    fun blockedForAttachment(bot: Bot?, kind: AttachmentKind, needsVision: Boolean = false): String? {
        if (bot == null) return null
        return BotPermissions.blockedLine(bot, "attach_files")
            ?: BotPermissions.blockedLine(bot, attachmentTool(kind, needsVision))
    }

    fun pdfSummary(pageCount: Int, readPages: List<Int>, unreadablePages: List<Int>, scanned: Boolean, lookedAtPictures: Boolean): String =
        PdfText.pageSummary(pageCount, readPages, unreadablePages, scanned, lookedAtPictures)
}
