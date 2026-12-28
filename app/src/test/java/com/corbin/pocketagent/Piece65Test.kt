package com.corbin.pocketagent

import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNotNull
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test

class Piece65Test {
    @Test
    fun resizeCapsLongEdgeAndStatesTheResize() {
        assertEquals(1280 to 960, AttachmentRules.fit(4000, 3000))
        assertEquals(960 to 1280, AttachmentRules.fit(3000, 4000))
        assertEquals(400 to 300, AttachmentRules.fit(400, 300))
        assertEquals(2, AttachmentRules.sampleSize(5000, 4000))
        val note = AttachmentRules.resizeNote(4000, 3000, 1280, 960)
        assertTrue(note.contains("4000x3000"))
        assertTrue(note.contains("1280x960"))
    }

    @Test
    fun phoneLimitsRefuseOverSizeWithPlainLines() {
        assertEquals(
            "Phone limit: pictures up to 20 MB, PDFs and documents up to 12 MB, other files up to 25 MB.",
            AttachmentRules.limitsLine()
        )
        assertNull(AttachmentRules.tooLargeFor(AttachmentKind.IMAGE, 20L * 1024 * 1024))
        assertTrue(AttachmentRules.tooLargeFor(AttachmentKind.IMAGE, 20L * 1024 * 1024 + 1)!!.contains("too large"))
        assertTrue(AttachmentRules.tooLargeFor(AttachmentKind.PDF, 12L * 1024 * 1024 + 1)!!.contains("12 MB"))
        assertTrue(AttachmentRules.tooLargeFor(AttachmentKind.TEXT, 12L * 1024 * 1024 + 1)!!.contains("12 MB"))
        assertNull(AttachmentRules.tooLargeFor(AttachmentKind.PDF, 12L * 1024 * 1024))
        assertTrue(AttachmentRules.tooLargeFor(AttachmentKind.AUDIO, 25L * 1024 * 1024 + 1)!!.contains("25 MB"))
        assertTrue(AttachmentRules.tooLargeFor(AttachmentKind.VIDEO, 25L * 1024 * 1024 + 1)!!.contains("25 MB"))
        assertNull(AttachmentRules.tooLargeFor(AttachmentKind.VIDEO, 25L * 1024 * 1024))
    }

    @Test
    fun visionUnsupportedUsesExactWordsAndOffersAVisionModel() {
        assertEquals("this bot's model can't look at pictures.", AttachmentRules.visionUnsupportedLine())
        assertEquals("switch to Gemini to read pictures.", AttachmentRules.visionOfferLine("Gemini"))
        val gem = Endpoints.gemini("gem-key")!!
        val nv = Endpoints.nvidia("nv-key", "qwen/qwen4-35b-a3b")!!
        assertTrue(gem.supportsImages)
        assertFalse(nv.supportsImages)
        val vision = Endpoints.forAttachments(listOf(gem, nv), true)
        assertEquals(listOf("gemini"), vision.map { it.provider })
    }

    @Test
    fun voiceAndVideoSayPlainlyWhatHappensAndSaveInLibrary() {
        val audio = AttachmentRules.audioLine()
        assertTrue(audio.contains("i can't hear voice notes yet"))
        assertTrue(audio.contains("transcription provider"))
        assertTrue(audio.contains("saved the file in this bot's Library"))
        val video = AttachmentRules.videoLine()
        assertTrue(video.contains("i can't hear video yet"))
        assertTrue(video.contains("transcription provider"))
        assertTrue(video.contains("saved the file in this bot's Library"))
        assertFalse(video.contains("watch"))
        assertEquals("i can't read that file type yet. i saved it in this bot's Library so you can open it later.", AttachmentRules.otherLine())
    }

    @Test
    fun permissionGateCoversAttachments() {
        val allowAll = Bot(1, "Rook", "", "blue", false, 0L)
        assertNull(AttachmentRules.blockedForAttachment(allowAll, AttachmentKind.IMAGE, true))
        assertNull(AttachmentRules.blockedForAttachment(allowAll, AttachmentKind.TEXT, false))
        assertNull(AttachmentRules.blockedForAttachment(allowAll, AttachmentKind.AUDIO, false))

        val noAttach = allowAll.copy(denyTools = "attach_files")
        assertNotNull(AttachmentRules.blockedForAttachment(noAttach, AttachmentKind.IMAGE, true))
        assertNotNull(AttachmentRules.blockedForAttachment(noAttach, AttachmentKind.AUDIO, false))

        val noVisionTool = allowAll.copy(denyTools = "read_image")
        assertEquals("Blocked for Rook: tool read_image is off for this bot.", AttachmentRules.blockedForAttachment(noVisionTool, AttachmentKind.IMAGE, true))
        assertEquals("Blocked for Rook: tool read_image is off for this bot.", AttachmentRules.blockedForAttachment(noVisionTool, AttachmentKind.PDF, true))
        assertNull(AttachmentRules.blockedForAttachment(noVisionTool, AttachmentKind.TEXT, false))

        val noExtract = allowAll.copy(denyTools = "extract_text")
        assertNotNull(AttachmentRules.blockedForAttachment(noExtract, AttachmentKind.TEXT, false))
        assertNotNull(AttachmentRules.blockedForAttachment(noExtract, AttachmentKind.PDF, false))
    }

    @Test
    fun attachmentKindsCoverNewMediaAndDocuments() {
        assertEquals(AttachmentKind.IMAGE, AttachmentRules.kind("image/jpeg", "photo.jpg"))
        assertEquals(AttachmentKind.PDF, AttachmentRules.kind("application/pdf", "doc.pdf"))
        assertEquals(AttachmentKind.TEXT, AttachmentRules.kind("text/html", "page.html"))
        assertEquals(AttachmentKind.DOC, AttachmentRules.kind("application/vnd.openxmlformats-officedocument.wordprocessingml.document", "letter.docx"))
        assertEquals(AttachmentKind.AUDIO, AttachmentRules.kind("audio/mpeg", "note.mp3"))
        assertEquals(AttachmentKind.VIDEO, AttachmentRules.kind("video/mp4", "clip.mp4"))
        assertEquals(AttachmentKind.OTHER, AttachmentRules.kind("application/msword", "letter.doc"))
        val card = Attachment(
            "photo.jpg", "image/jpeg", bytes = 1234L, kind = AttachmentKind.IMAGE, savedName = "photo.jpg",
            resizeNote = "resized picture from 4000x3000 to 1280x960 before upload"
        )
        assertEquals("photo.jpg", card.name)
        assertEquals("photo.jpg", card.savedName)
        assertFalse(card.hidden)
        assertTrue(card.resizeNote.contains("1280x960"))
    }
}
